import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AiRecord,
  FileVersion,
  QmsFile,
  Template,
} from '../../entities';
import {
  AiTaskType,
  AuditAction,
  BLOCKED_PUBLIC_AI_LEVELS,
  ConfidentialityLevel,
  FILE_STATUS_LABELS,
  FileStatus,
  RoleCode,
} from '../../common/enums';
import {
  computeStructuredDiff,
  cosineSimilarity,
} from '../../common/utils/crypto.util';
import { AuditService } from '../audit/audit.service';
import { TemplatesService } from '../templates/templates.service';
import { SettingsService } from '../settings/settings.service';
import { AuthUser } from '../../common/decorators';
import { AiLlmRouterService } from './ai-llm-router.service';
import { AiDocumentToolsService } from './ai-document-tools.service';

const PROMPT_VERSIONS: Record<AiTaskType, string> = {
  [AiTaskType.DIFF_IMPACT]: 'qms-diff-impact-v1.2',
  [AiTaskType.FORMAT_CHECK]: 'qms-format-check-v1.1',
  [AiTaskType.DUPLICATE_CONFLICT]: 'qms-dup-conflict-v1.0',
  [AiTaskType.PRE_AUDIT]: 'qms-pre-audit-v1.0',
  [AiTaskType.SMART_INGEST]: 'qms-smart-ingest-v1.0',
  [AiTaskType.POLISH_CLAUSE]: 'qms-polish-clause-v1.0',
};

/**
 * AI 辅助建议服务（严格合规红线）：
 * 1. AI 永远只生成“草稿/建议”并写入 ai_records，严禁直接签名、批准或改写已生效文件；
 * 2. 密级路由隔离：CONFIDENTIAL / CUSTOMER_DRAWING / IATF_SPECIAL 绝对禁止外发公有云 API，
 *    硬编码强制降级至本地规则引擎或私有化 Ollama，并记录安全拦截审计日志；
 * 3. AI 建议、提示词版本、模型版本、人工修改与确认记录必须随文件版本永久存档。
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    @InjectRepository(AiRecord)
    private readonly aiRepo: Repository<AiRecord>,
    @InjectRepository(QmsFile)
    private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion)
    private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
    private readonly templatesService: TemplatesService,
    private readonly settingsService: SettingsService,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
    private readonly llmRouter: AiLlmRouterService,
    private readonly docTools: AiDocumentToolsService,
  ) {}

  private callAdvisoryModel(params: {
    confidentialityLevel: ConfidentialityLevel;
    systemPrompt: string;
    userPrompt: string;
    localFallback: () => Record<string, any>;
    operator: AuthUser;
    fileId: string;
    docNumber: string;
  }) {
    return this.llmRouter.callAdvisoryModel(params);
  }

  /**
   * AI 功能 1：新旧版本差异比对与变更影响分析（规则 diff + 轻量摘要，输出变更摘要 + 影响清单）
   */
  async analyzeDiffImpact(
    fileId: string,
    oldVersionId: string,
    newVersionId: string,
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const [oldVer, newVer] = await Promise.all([
      this.versionRepo.findOne({ where: { id: oldVersionId, fileId } }),
      this.versionRepo.findOne({ where: { id: newVersionId, fileId } }),
    ]);
    if (!oldVer || !newVer) throw new NotFoundException('对比版本不存在');

    const diff = computeStructuredDiff(oldVer.textContent || '', newVer.textContent || '');
    const addedText = diff.changes
      .filter((c) => c.type === 'added')
      .map((c) => c.value.trim())
      .filter(Boolean)
      .join('\n');
    const removedText = diff.changes
      .filter((c) => c.type === 'removed')
      .map((c) => c.value.trim())
      .filter(Boolean)
      .join('\n');

    // 基于质量体系关键词提取影响维度（本地确定性规则，外审可复现）
    const buildLocalAnalysis = () => {
      const combinedDelta = `${addedText}\n${removedText}`;
      const impacts: { dimension: string; severity: 'HIGH' | 'MEDIUM' | 'LOW'; detail: string; actionSuggested: string }[] = [];

      if (/公差|扭矩|温度|压力|参数|检验频次|抽样|CPK|SPC|±|mm|N·m/i.test(combinedDelta)) {
        impacts.push({
          dimension: '工艺参数 / 检验标准变更',
          severity: 'HIGH',
          detail: '检测到数值参数、公差或检验频次修订，直接影响现场作业与过程能力（IATF 16949 8.5.1）。',
          actionSuggested: '建议同步更新控制计划（CP）、PFMEA，并对产线操作员/IPQC 开启“培训合格才生效”门禁。',
        });
      }
      if (/IATF|特殊特性|安全|CC|SC|防错|Poka-Yoke|追溯/i.test(combinedDelta)) {
        impacts.push({
          dimension: 'IATF 16949 特殊特性 / 追溯要求',
          severity: 'HIGH',
          detail: '涉及特殊特性、防错或可追溯性条款变更，需评估是否触发客户 PPAP 通知。',
          actionSuggested: '建议由质量经理评估是否需向主机厂提交工程变更通知（ECN/PPAP）。',
        });
      }
      if (/表单|记录|FM-|表单编号|保存期限|存档/i.test(combinedDelta)) {
        impacts.push({
          dimension: '关联表单与质量记录影响',
          severity: 'MEDIUM',
          detail: '正文提及表单或记录归档要求变化，可能需同步升级下游表单模板。',
          actionSuggested: '请文控员核查受控台账中关联 FM 类表单版本是否同步修订。',
        });
      }
      if (/职责|部门|岗位|审批|授权|签字/i.test(combinedDelta)) {
        impacts.push({
          dimension: '岗位职责与分发范围影响',
          severity: 'MEDIUM',
          detail: '检测到职责或部门分工表述变更，可能影响文件分发范围与培训人员名单。',
          actionSuggested: '请确认分发范围（当前：' + (file.distributionScope || []).join('、') + '）是否需扩充。',
        });
      }
      if (impacts.length === 0) {
        impacts.push({
          dimension: '文字规范与一般性说明修订',
          severity: 'LOW',
          detail: '未检测到关键工艺参数或特殊特性关键词变动，属于常规文本完善。',
          actionSuggested: '按标准分发范围下发阅读确认培训任务即可。',
        });
      }

      const summary = `版本由 ${oldVer.versionNo} 升至 ${newVer.versionNo}：共新增 ${diff.addedLines} 行、删除 ${diff.removedLines} 行。` +
        `识别出 ${impacts.length} 项潜在体系影响（最高风险：${impacts[0].severity}），涉及分发部门：${(file.distributionScope || []).join('、')}。` +
        `【AI建议稿，须由起草人/文控员人工复核确认后方可记入正式变更记录】`;

      return {
        advisoryDisclaimer: 'AI 输出仅为建议草稿，不构成正式受控结论，须人工确认后方可写入变更记录。',
        oldVersionNo: oldVer.versionNo,
        newVersionNo: newVer.versionNo,
        diffStats: {
          addedLines: diff.addedLines,
          removedLines: diff.removedLines,
          unchangedLines: diff.unchangedLines,
        },
        changeSummaryDraft: summary,
        impactList: impacts,
        affectedDepartments: file.distributionScope || [file.department],
        recommendTrainingExam: impacts.some((i) => i.severity === 'HIGH'),
        diffChanges: diff.changes,
      };
    };

    const routed = await this.callAdvisoryModel({
      confidentialityLevel: file.confidentialityLevel,
      systemPrompt:
        '你是ISO 9001和IATF 16949文控合规助手。请以JSON返回 changeSummaryDraft (字符串) 和 impactList (数组，元素含 dimension, severity, detail, actionSuggested)。',
      userPrompt: `文件：${file.docNumber} ${file.title}\n旧版(${oldVer.versionNo})删除内容：\n${removedText}\n新版(${newVer.versionNo})新增内容：\n${addedText}`,
      localFallback: buildLocalAnalysis,
      operator: user,
      fileId: file.id,
      docNumber: file.docNumber,
    });

    const record = await this.aiRepo.save(
      this.aiRepo.create({
        fileId: file.id,
        versionId: newVer.id,
        docNumber: file.docNumber,
        versionNo: newVer.versionNo,
        taskType: AiTaskType.DIFF_IMPACT,
        confidentialityLevel: file.confidentialityLevel,
        blockedPublicCloud: routed.blockedPublicCloud,
        routingChannel: routed.routingChannel,
        modelVersion: routed.modelVersion,
        promptVersion: PROMPT_VERSIONS[AiTaskType.DIFF_IMPACT],
        inputSnapshot: `Compare ${oldVer.versionNo} -> ${newVer.versionNo} (+${diff.addedLines}/-${diff.removedLines})`,
        suggestionPayload: routed.payload,
        humanConfirmed: false,
        requestedById: user.id,
        requestedByName: user.displayName,
      }),
    );

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.AI_SUGGESTION_GENERATED,
      targetType: 'AI_RECORD',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: newVer.versionNo,
      afterSummary: {
        aiRecordId: record.id,
        taskType: AiTaskType.DIFF_IMPACT,
        routingChannel: routed.routingChannel,
        modelVersion: routed.modelVersion,
        promptVersion: record.promptVersion,
        blockedPublicCloud: routed.blockedPublicCloud,
      },
    });

    return record;
  }

  /**
   * AI 功能 2：模板自动套用与格式合规检查建议
   */
  async suggestFormatFix(fileId: string, versionId: string, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({ where: { id: versionId, fileId } });
    if (!version) throw new NotFoundException('版本不存在');

    const tpl = file.templateId
      ? await this.templateRepo.findOne({ where: { id: file.templateId } })
      : await this.templateRepo.findOne({ where: { category: file.category } });
    if (!tpl) throw new NotFoundException('未找到对应类别的受控模板');

    const checkResult = this.templatesService.validateContent(tpl, {
      docNumber: file.docNumber,
      title: file.title,
      versionNo: version.versionNo,
      department: file.department,
      reviewDate: file.reviewDate,
      textContent: version.textContent,
      wecomDocUrl: version.wecomDocUrl,
    });

    const buildSuggestedDraft = () => {
      let patched = version.textContent || '';
      if (!patched.includes('文件编号')) {
        patched =
          `【受控页眉】文件编号：${file.docNumber} | 版本：${version.versionNo} | 受控状态：受控文件 CONTROLLED | 适用部门：${file.department}\n\n` +
          patched;
      }
      for (const sec of tpl.requiredSections || []) {
        const cleanKeyword = sec.replace(/^\d+[\.\、\s]*/, '').trim();
        if (!patched.includes(sec) && (!cleanKeyword || !patched.includes(cleanKeyword))) {
          patched += `\n\n${sec}\n（待起草人补充「${sec}」受控说明内容）`;
        }
      }
      return {
        advisoryDisclaimer: 'AI 补全文本仅为建议草稿，须人工核对确认后方可更新至草稿正文。',
        formatCheckResult: checkResult,
        suggestedContentPatch: patched,
      };
    };

    const routed = await this.callAdvisoryModel({
      confidentialityLevel: file.confidentialityLevel,
      systemPrompt: '你是质量体系文件格式校验顾问。返回JSON包含 formatNotes (字符串数组)。',
      userPrompt: `模板:${tpl.name} 缺项:${checkResult.missingItems.join('；')}`,
      localFallback: buildSuggestedDraft,
      operator: user,
      fileId: file.id,
      docNumber: file.docNumber,
    });

    const record = await this.aiRepo.save(
      this.aiRepo.create({
        fileId: file.id,
        versionId: version.id,
        docNumber: file.docNumber,
        versionNo: version.versionNo,
        taskType: AiTaskType.FORMAT_CHECK,
        confidentialityLevel: file.confidentialityLevel,
        blockedPublicCloud: routed.blockedPublicCloud,
        routingChannel: routed.routingChannel,
        modelVersion: routed.modelVersion,
        promptVersion: PROMPT_VERSIONS[AiTaskType.FORMAT_CHECK],
        inputSnapshot: `Template=${tpl.code}, Score=${checkResult.score}`,
        suggestionPayload: routed.payload,
        humanConfirmed: false,
        requestedById: user.id,
        requestedByName: user.displayName,
      }),
    );

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.AI_SUGGESTION_GENERATED,
      targetType: 'AI_RECORD',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      afterSummary: {
        aiRecordId: record.id,
        taskType: AiTaskType.FORMAT_CHECK,
        score: checkResult.score,
        passed: checkResult.passed,
      },
    });

    return record;
  }

  /**
   * AI 功能 3：重复 / 冲突文件识别（本地向量余弦相似度计算，完全在企业内网完成，由文控员裁决）
   */
  async detectDuplicateOrConflict(fileId: string, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const targetVersion =
      (file.workingVersionId &&
        (await this.versionRepo.findOne({ where: { id: file.workingVersionId } }))) ||
      (file.currentEffectiveVersionId &&
        (await this.versionRepo.findOne({ where: { id: file.currentEffectiveVersionId } }))) ||
      (await this.versionRepo.findOne({
        where: { fileId: file.id },
        order: { createdAt: 'DESC' },
      }));

    const targetCorpus = `${file.title}\n${file.isoClause || ''}\n${targetVersion?.textContent || file.searchText || ''}`;

    const otherFiles = await this.fileRepo.find();
    const candidates: {
      fileId: string;
      docNumber: string;
      title: string;
      category: string;
      department: string;
      status: string;
      similarity: number;
      riskLevel: 'HIGH_DUPLICATE' | 'POTENTIAL_CONFLICT' | 'RELATED';
      reason: string;
    }[] = [];

    for (const other of otherFiles) {
      if (other.id === file.id || other.status === FileStatus.OBSOLETE) continue;
      const otherCorpus = `${other.title}\n${other.isoClause || ''}\n${other.searchText || ''}`;
      const sim = cosineSimilarity(targetCorpus, otherCorpus);
      if (sim >= 0.15) {
        let riskLevel: 'HIGH_DUPLICATE' | 'POTENTIAL_CONFLICT' | 'RELATED' = 'RELATED';
        let reason = '语义主题存在交叉，建议核对引用编号一致性';
        if (sim >= 0.55) {
          riskLevel = 'HIGH_DUPLICATE';
          reason = '正文与标题高度相似，疑似重复建档或职责重叠，请文控员裁决是否合并或作废其一';
        } else if (sim >= 0.3 || (other.isoClause && other.isoClause === file.isoClause && other.category === file.category)) {
          riskLevel = 'POTENTIAL_CONFLICT';
          reason = '适用条款/流程范围高度重合，存在参数口径冲突风险，建议文控员联合部门核对';
        }

        candidates.push({
          fileId: other.id,
          docNumber: other.docNumber,
          title: other.title,
          category: other.category,
          department: other.department,
          status: other.status,
          similarity: sim,
          riskLevel,
          reason,
        });
      }
    }

    candidates.sort((a, b) => b.similarity - a.similarity);
    const topMatches = candidates.slice(0, 8);

    const payload = {
      advisoryDisclaimer: '向量相似度提示仅供参考，最终是否合并/修订/保留由文控员（DCC）人工裁决。',
      scannedDocuments: otherFiles.length - 1,
      matchesCount: topMatches.length,
      matches: topMatches,
    };

    const record = await this.aiRepo.save(
      this.aiRepo.create({
        fileId: file.id,
        versionId: targetVersion?.id || null,
        docNumber: file.docNumber,
        versionNo: targetVersion?.versionNo || file.currentVersion,
        taskType: AiTaskType.DUPLICATE_CONFLICT,
        confidentialityLevel: file.confidentialityLevel,
        blockedPublicCloud: BLOCKED_PUBLIC_AI_LEVELS.includes(file.confidentialityLevel),
        routingChannel: 'LOCAL_VECTOR_ENGINE',
        modelVersion: 'local-cjk-bigram-tfidf-cosine-v1.0',
        promptVersion: PROMPT_VERSIONS[AiTaskType.DUPLICATE_CONFLICT],
        inputSnapshot: `Scanned ${otherFiles.length - 1} active docs`,
        suggestionPayload: payload,
        humanConfirmed: false,
        requestedById: user.id,
        requestedByName: user.displayName,
      }),
    );

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.AI_SUGGESTION_GENERATED,
      targetType: 'AI_RECORD',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: targetVersion?.versionNo,
      afterSummary: {
        aiRecordId: record.id,
        taskType: AiTaskType.DUPLICATE_CONFLICT,
        matchesCount: topMatches.length,
        topMatch: topMatches[0]?.docNumber || null,
      },
    });

    return record;
  }

  /**
   * 人工确认 AI 建议（合规红线：只有经人工修改/确认后，才能把变更摘要写入草稿版本；已生效版本仍只读锁定）
   */
  async confirmSuggestion(
    recordId: string,
    dto: { humanModifiedSummary?: string; applyToDraft?: boolean; decisionNote?: string },
    user: AuthUser,
  ) {
    const record = await this.aiRepo.findOne({ where: { id: recordId } });
    if (!record) throw new NotFoundException('AI建议记录不存在');

    const nowIso = new Date().toISOString();
    record.humanConfirmed = true;
    record.humanModifiedPayload = {
      humanModifiedSummary: dto.humanModifiedSummary || null,
      decisionNote: dto.decisionNote || '人工复核确认采用',
      applyToDraft: Boolean(dto.applyToDraft),
    };
    record.confirmedById = user.id;
    record.confirmedByName = user.displayName;
    record.confirmedAt = nowIso;

    // 若人工选择将确认后的内容写入草稿变更说明，仅允许写入未锁定的 DRAFT 版本
    let appliedToVersion = false;
    if (dto.applyToDraft && record.versionId) {
      const ver = await this.versionRepo.findOne({ where: { id: record.versionId } });
      if (ver) {
        if (ver.isLocked || ver.status === FileStatus.EFFECTIVE || ver.status === FileStatus.OBSOLETE) {
          throw new BadRequestException(
            '合规红线：已生效/已作废版本只读锁定，不可将 AI 确认记录写入该版本',
          );
        }
        if (record.taskType === AiTaskType.DIFF_IMPACT) {
          ver.changeSummary =
            dto.humanModifiedSummary ||
            record.suggestionPayload?.changeSummaryDraft ||
            ver.changeSummary;
          await this.versionRepo.save(ver);
          appliedToVersion = true;
        } else if (
          record.taskType === AiTaskType.FORMAT_CHECK &&
          record.suggestionPayload?.suggestedContentPatch
        ) {
          ver.textContent =
            dto.humanModifiedSummary || record.suggestionPayload.suggestedContentPatch;
          await this.versionRepo.save(ver);
          appliedToVersion = true;
        }
      }
    }

    const saved = await this.aiRepo.save(record);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.AI_SUGGESTION_CONFIRMED,
      targetType: 'AI_RECORD',
      targetId: record.fileId,
      docNumber: record.docNumber,
      versionNo: record.versionNo,
      afterSummary: {
        aiRecordId: record.id,
        taskType: record.taskType,
        confirmedBy: user.displayName,
        appliedToVersion,
        decisionNote: dto.decisionNote,
      },
    });

    return { ...saved, appliedToVersion };
  }

  async listRecords(fileId?: string) {
    const where: any = {};
    if (fileId) where.fileId = fileId;
    return this.aiRepo.find({ where, order: { createdAt: 'DESC' }, take: 100 });
  }

  /**
   * 测试当前后台配置的大模型连通性（委托至 AiLlmRouterService）
   */
  testConnection(operator: AuthUser) {
    return this.llmRouter.testConnection(operator);
  }

  private computeDaysUntilReview(file: QmsFile): number | null {
    if (!file.reviewDate || file.status !== FileStatus.EFFECTIVE) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(file.reviewDate);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  /**
   * 体系文件智能问答助手（严格 RBAC 权限过滤 + 密级防泄露 RAG：支持国内大模型 API / 内网 Ollama / 免费本地引擎自动降级）
   */
  async answerQmsQuestion(question: string, siteCode: string | undefined, user: AuthUser) {
    const q = (question || '').trim();
    if (!q) {
      throw new BadRequestException('请输入需要查询的体系问题');
    }

    // 1. RBAC 权限过滤可见受控文件（严防普通员工越权问到草稿/作废文件）
    const isAdminOrDcc = user.roles.some((r) =>
      [RoleCode.ADMIN, RoleCode.DOC_CONTROLLER].includes(r),
    );
    const isEmployeeOnly =
      user.roles.length === 1 && user.roles[0] === RoleCode.EMPLOYEE;
    const isAuditorOnly =
      user.roles.includes(RoleCode.AUDITOR) &&
      !isAdminOrDcc &&
      !user.roles.includes(RoleCode.QUALITY_MANAGER);

    const allFiles = await this.fileRepo.find({ order: { updatedAt: 'DESC' } });
    const visibleFiles = allFiles.filter((file) => {
      if (siteCode && siteCode !== 'ALL' && (file.siteCode || 'HQ') !== siteCode) {
        return false;
      }
      if (isEmployeeOnly) {
        if (!file.currentEffectiveVersionId || file.status !== FileStatus.EFFECTIVE) return false;
        const scope = file.distributionScope || ['ALL'];
        return (
          scope.includes('ALL') ||
          scope.includes('全员') ||
          scope.includes(user.department) ||
          file.department === user.department
        );
      }
      if (isAuditorOnly) {
        return [FileStatus.EFFECTIVE, FileStatus.OBSOLETE].includes(file.status);
      }
      if (!isAdminOrDcc) {
        if (file.status === FileStatus.OBSOLETE && !user.roles.includes(RoleCode.QUALITY_MANAGER)) {
          return false;
        }
        if (
          [FileStatus.DRAFT, FileStatus.IN_REVIEW, FileStatus.APPROVED].includes(file.status) &&
          !file.currentEffectiveVersionId
        ) {
          return (
            file.ownerId === user.id ||
            (file.reviewerIds || []).includes(user.id) ||
            user.roles.includes(RoleCode.QUALITY_MANAGER) ||
            (user.roles.includes(RoleCode.DEPT_MANAGER) && file.department === user.department)
          );
        }
      }
      return true;
    });

    // 2. 检索最相关的受控文件（支持逾期、待联动、过程代码、条款、正文全文关键词相关性）
    const lower = q.toLowerCase();
    const codeMatch = q.toUpperCase().match(/COP\d{2}|SP\d{2}|MP\d{2}/);
    const clauseMatch = q.match(/\b\d+\.\d+(?:\.\d+)*\b/);

    const overdueFiles = visibleFiles.filter((f) => {
      const d = this.computeDaysUntilReview(f);
      return d !== null && d < 0;
    });
    const dueSoonFiles = visibleFiles.filter((f) => {
      const d = this.computeDaysUntilReview(f);
      return d !== null && d >= 0 && d <= 30;
    });
    const cascadeFiles = visibleFiles.filter((f) => Boolean(f.cascadeAlert && !f.cascadeTaskNo));

    let matched: QmsFile[] = [];
    let localAnswer = '';

    if (lower.includes('逾期')) {
      matched = overdueFiles.slice(0, 6);
      localAnswer = overdueFiles.length
        ? `当前共有 ${overdueFiles.length} 份受控文件已逾期未复审：\n` +
          overdueFiles
            .map((f) => `• ${f.docNumber}《${f.title}》（复审日 ${f.reviewDate}，已逾期 ${Math.abs(this.computeDaysUntilReview(f) || 0)} 天）`)
            .join('\n')
        : '当前可见范围内没有复审逾期的受控文件。';
    } else if (lower.includes('联动')) {
      matched = cascadeFiles.slice(0, 6);
      localAnswer = cascadeFiles.length
        ? `发现 ${cascadeFiles.length} 份下游受控文件待联动修订：\n` +
          cascadeFiles.map((f) => `• ${f.docNumber}《${f.title}》：${f.cascadeAlert}`).join('\n')
        : '所有父子血缘受控文件均已版本对齐，当前无待联动项。';
    } else if (lower.includes('即将到期') || lower.includes('30天') || lower.includes('待复审')) {
      matched = [...overdueFiles, ...dueSoonFiles].slice(0, 6);
      localAnswer = matched.length
        ? `当前有 ${overdueFiles.length} 份已逾期、${dueSoonFiles.length} 份 30 天内待复审：\n` +
          matched.map((f) => `• ${f.docNumber}《${f.title}》（复审日 ${f.reviewDate}）`).join('\n')
        : '未来 30 天内暂无到期复审的受控文件。';
    } else {
      const tokens = q
        .replace(/[？?！!，,。.\s]+/g, ' ')
        .split(' ')
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 2);

      const scored = visibleFiles
        .map((f) => {
          let score = 0;
          const hay = `${f.docNumber} ${f.title} ${f.isoClause || ''} ${f.processCode || ''} ${f.department} ${f.searchText || ''}`.toLowerCase();
          if (codeMatch && f.processCode === codeMatch[0]) score += 12;
          if (clauseMatch && (f.isoClause || '').includes(clauseMatch[0])) score += 10;
          if (hay.includes(lower)) score += 8;
          for (const tk of tokens) {
            if (f.title.toLowerCase().includes(tk) || f.docNumber.toLowerCase().includes(tk)) score += 5;
            else if (hay.includes(tk)) score += 2;
          }
          // 额外加权字符二元组匹配（兼容中文整句提问）
          for (let i = 0; i < Math.min(lower.length - 1, 20); i++) {
            const bg = lower.slice(i, i + 2);
            if (/[\u4e00-\u9fa5]{2}/.test(bg) && hay.includes(bg)) score += 1;
          }
          return { file: f, score };
        })
        .filter((x) => x.score >= 2)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      matched = scored.map((x) => x.file);
      localAnswer = matched.length
        ? `为您检索到 ${matched.length} 份相关受控文件：\n` +
          matched
            .map(
              (f) =>
                `• ${f.docNumber}《${f.title}》[${FILE_STATUS_LABELS[f.status]} ${f.currentVersion} · ${f.department} · ${f.isoClause || '7.5'}]`,
            )
            .join('\n')
        : `在当前权限可见的 ${visibleFiles.length} 份受控文件中未直接命中关键词，建议尝试提问过程代码（如 COP02、SP07）、标准条款（如 7.5、8.5）、工艺关键词（如 扭矩、首件）或「有哪些逾期文件」。`;
    }

    // 加载命中文件的正文片段用于大模型 RAG 推理
    const versionMap = new Map<string, string>();
    for (const f of matched.slice(0, 4)) {
      const targetVid = f.currentEffectiveVersionId || f.workingVersionId;
      if (targetVid) {
        const ver = await this.versionRepo.findOne({ where: { id: targetVid } });
        if (ver?.textContent) {
          versionMap.set(f.id, ver.textContent.slice(0, 650));
        }
      }
    }

    const citations = matched.slice(0, 5).map((f) => ({
      id: f.id,
      docNumber: f.docNumber,
      title: f.title,
      versionNo: f.currentVersion,
      status: f.status,
      statusLabel: FILE_STATUS_LABELS[f.status],
      confidentialityLevel: f.confidentialityLevel,
    }));

    // 3. 密级防泄露隔离 + 实时大模型路由
    const runtime = await this.settingsService.getAiRuntimeConfig();
    const restrictedDocs = matched.filter((f) =>
      BLOCKED_PUBLIC_AI_LEVELS.includes(f.confidentialityLevel),
    );
    const safeDocs = matched.filter(
      (f) => !BLOCKED_PUBLIC_AI_LEVELS.includes(f.confidentialityLevel),
    );

    const buildContextBlock = (docs: QmsFile[]) => {
      const summaryLine = `【受控库实时概览】可见文件 ${visibleFiles.length} 份，复审逾期 ${overdueFiles.length} 份，30天内待复审 ${dueSoonFiles.length} 份，待联动修订 ${cascadeFiles.length} 份。`;
      if (!docs.length) return summaryLine;
      const docBlocks = docs.map((f) => {
        const snippet = versionMap.get(f.id) || (f.searchText || '').slice(0, 300);
        return `---\n编号：${f.docNumber} | 标题：${f.title} | 版本：${f.currentVersion} | 状态：${FILE_STATUS_LABELS[f.status]} | 过程：${f.processCode} | 部门：${f.department} | 条款：${f.isoClause || '7.5'} | 复审日：${f.reviewDate || '-'}\n正文摘录：${snippet}`;
      });
      return `${summaryLine}\n${docBlocks.join('\n')}`;
    };

    const systemPrompt =
      '你是制造业 ISO 9001 / IATF 16949 质量体系文件文控助手。请严格基于提供的【受控文件摘录】用简洁、专业的中文回答用户问题，必须明确引用对应文件编号与版本号，禁止编造未提供的条款或数据。';

    // 路径 A：若命中机密/客户图纸/IATF特殊特性，优先走内网 Ollama，绝不外发公有云
    if (restrictedDocs.length > 0 && runtime.ollamaUrl) {
      try {
        const res = await fetch(`${runtime.ollamaUrl.replace(/\/$/, '')}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: runtime.ollamaModel,
            stream: false,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `问题：${q}\n\n${buildContextBlock(matched)}` },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const reply = data?.message?.content?.trim();
          if (reply) {
            return {
              answer: reply,
              routingChannel: 'LOCAL_OLLAMA',
              modelVersion: `ollama/${runtime.ollamaModel}`,
              blockedPublicCloud: true,
              citations,
            };
          }
        }
      } catch (err: any) {
        this.logger.warn(`QA Ollama fallback: ${err?.message}`);
      }
    }

    // 路径 B：公有云国内大模型 API（仅允许发送 PUBLIC / INTERNAL 级受控文件，机密文件严格剥离不出内网）
    if (runtime.cnApiUrl && runtime.cnApiKey) {
      if (restrictedDocs.length > 0 && safeDocs.length === 0) {
        return {
          answer: `【密级隔离保护】命中的文件均属于机密/客户图纸/IATF 特殊特性，已硬阻断公有云 AI 外发，以下由纯本地检索引擎直接返回：\n\n${localAnswer}`,
          routingChannel: 'LOCAL_RULE_ENGINE',
          modelVersion: 'local-rule-qms-engine (密级隔离拦截)',
          blockedPublicCloud: true,
          citations,
        };
      }

      try {
        const res = await fetch(`${runtime.cnApiUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${runtime.cnApiKey}`,
          },
          body: JSON.stringify({
            model: runtime.cnModel,
            temperature: 0.2,
            max_tokens: 500,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `问题：${q}\n\n${buildContextBlock(safeDocs)}` },
            ],
          }),
          signal: AbortSignal.timeout(12000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const reply = data?.choices?.[0]?.message?.content?.trim();
          if (reply) {
            const note =
              restrictedDocs.length > 0
                ? `\n\n（安全提示：另有 ${restrictedDocs.length} 份机密/图纸文件已自动隔离，未发送至云端大模型）`
                : '';
            return {
              answer: `${reply}${note}`,
              routingChannel: 'CN_LLM_API',
              modelVersion: runtime.cnModel,
              blockedPublicCloud: restrictedDocs.length > 0,
              citations,
            };
          }
        }
      } catch (err: any) {
        this.logger.warn(`QA CN_LLM_API failed (${err?.message}); falling back to local engine.`);
      }
    }

    // 路径 C：若仅配了内网 Ollama（未配云端 API Key），普通文件也使用内网 Ollama 增强回答
    if (runtime.ollamaUrl) {
      try {
        const res = await fetch(`${runtime.ollamaUrl.replace(/\/$/, '')}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: runtime.ollamaModel,
            stream: false,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `问题：${q}\n\n${buildContextBlock(matched)}` },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const reply = data?.message?.content?.trim();
          if (reply) {
            return {
              answer: reply,
              routingChannel: 'LOCAL_OLLAMA',
              modelVersion: `ollama/${runtime.ollamaModel}`,
              blockedPublicCloud: false,
              citations,
            };
          }
        }
      } catch (err: any) {
        this.logger.warn(`QA Local Ollama failed (${err?.message}); using local rule engine.`);
      }
    }

    // 路径 D：零成本默认离线本地检索引擎
    return {
      answer: localAnswer,
      routingChannel: 'LOCAL_RULE_ENGINE',
      modelVersion: 'local-rule-qms-engine (免费本地检索)',
      blockedPublicCloud: restrictedDocs.length > 0,
      citations,
    };
  }

  // 以下文档智能工具均委托至独立职责的 AiDocumentToolsService
  preAuditDraft(
    fileId: string,
    versionId: string,
    draftTextOverride: string | undefined,
    operator: AuthUser,
  ) {
    return this.docTools.preAuditDraft(fileId, versionId, draftTextOverride, operator);
  }

  polishClause(
    params: {
      fileId: string;
      versionId?: string;
      selectedText: string;
      mode?: 'ISO_FORMAL' | 'QUANTIFY' | 'CONCISE';
    },
    operator: AuthUser,
  ) {
    return this.docTools.polishClause(params, operator);
  }

  getCrossReferenceHealth(user: AuthUser) {
    return this.docTools.getCrossReferenceHealth(user);
  }

  getFileCrossReferences(fileId: string, user: AuthUser) {
    return this.docTools.getFileCrossReferences(fileId, user);
  }

  parseSmartIngestDocument(
    uploadedFile: Express.Multer.File,
    options: { siteCode?: string; confidentialityLevel?: ConfidentialityLevel; reservedDocNumbers?: Set<string> },
    operator: AuthUser,
  ) {
    return this.docTools.parseSmartIngestDocument(uploadedFile, options, operator);
  }

  parseSmartIngestBatch(
    uploadedFiles: Express.Multer.File[],
    options: { siteCode?: string; confidentialityLevel?: ConfidentialityLevel },
    operator: AuthUser,
  ) {
    return this.docTools.parseSmartIngestBatch(uploadedFiles, options, operator);
  }
}
