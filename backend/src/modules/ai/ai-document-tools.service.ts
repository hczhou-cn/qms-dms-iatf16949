import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AiRecord,
  FileVersion,
  QmsFile,
  QmsOrganization,
  QmsProcess,
  QmsSite,
  Template,
} from '../../entities';
import {
  AiTaskType,
  AuditAction,
  ConfidentialityLevel,
  FileStatus,
} from '../../common/enums';
import { AuthUser } from '../../common/decorators';
import { analyzeCrossReferenceGraph } from '../../common/utils/cross-reference.util';
import {
  buildLocalSmartIngestPlan,
  extractRawDocumentContent,
  runLocalCompliancePreAudit,
} from '../../common/utils/doc-intelligence.util';
import { validateUploadedFile } from '../../common/utils/upload-security.util';
import { buildFiveSegmentCode } from '../files/process-catalog';
import { AuditService } from '../audit/audit.service';
import { AiLlmRouterService } from './ai-llm-router.service';

/**
 * 文控员 AI 文档智能工具服务（独立职责：合规预审官 / 全库交叉引用死链体检 / Word & PDF 批量解析洗稿建档）
 */
@Injectable()
export class AiDocumentToolsService {
  constructor(
    @InjectRepository(AiRecord)
    private readonly aiRepo: Repository<AiRecord>,
    @InjectRepository(QmsFile)
    private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion)
    private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
    @InjectRepository(QmsProcess)
    private readonly processRepo: Repository<QmsProcess>,
    @InjectRepository(QmsOrganization)
    private readonly orgRepo: Repository<QmsOrganization>,
    @InjectRepository(QmsSite)
    private readonly siteRepo: Repository<QmsSite>,
    private readonly llmRouter: AiLlmRouterService,
    private readonly auditService: AuditService,
  ) {}

  async preAuditDraft(
    fileId: string,
    versionId: string,
    draftTextOverride: string | undefined,
    operator: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');

    const version = versionId
      ? await this.versionRepo.findOne({ where: { id: versionId, fileId } })
      : await this.versionRepo.findOne({ where: { fileId }, order: { createdAt: 'DESC' } });
    if (!version) throw new NotFoundException('文件版本不存在');

    const template = file.templateId
      ? await this.templateRepo.findOne({ where: { id: file.templateId } })
      : await this.templateRepo.findOne({ where: { category: file.category, isActive: true } });

    const textContent = (draftTextOverride ?? version.textContent ?? '').trim();
    const localReport = runLocalCompliancePreAudit({
      title: file.title,
      category: file.category,
      textContent,
      requiredSections: template?.requiredSections || [],
    });

    const llmResult = await this.llmRouter.callAdvisoryModel({
      confidentialityLevel: file.confidentialityLevel,
      systemPrompt:
        '你是资深 ISO 9001 & IATF 16949 文控预审官。请审查受控文件草稿中的模糊表述、缺少量化公差/频次、职责不明、引用未写受控编号等问题。严格输出 JSON：{"extraSummary": "一段精炼总评", "extraIssues": [{"title":"问题标题","severity":"HIGH|MEDIUM|LOW","snippet":"原文片段","reason":"不符合原因","suggestedRewrite":"合规改写建议"}]}，最多补充 4 条高价值问题。',
      userPrompt: `文件编号：${file.docNumber}\n标题：${file.title}\n类别：${file.category}\n条款：${file.isoClause || ''}\n正文：\n${textContent.slice(0, 4000)}`,
      localFallback: () => ({ extraSummary: '', extraIssues: [] }),
      operator,
      fileId: file.id,
      docNumber: file.docNumber,
    });

    const mergedIssues = [...localReport.issues];
    if (Array.isArray(llmResult.payload?.extraIssues)) {
      let extraIdx = mergedIssues.length + 1;
      for (const ei of llmResult.payload.extraIssues.slice(0, 4)) {
        if (!ei?.title || !ei?.suggestedRewrite) continue;
        mergedIssues.push({
          id: `PA-AI-${extraIdx++}`,
          category: 'VAGUE_PHRASE',
          severity: ['HIGH', 'MEDIUM', 'LOW'].includes(ei.severity) ? ei.severity : 'MEDIUM',
          title: `[AI语义] ${ei.title}`,
          snippet: String(ei.snippet || '').slice(0, 120),
          reason: String(ei.reason || 'AI 语义合规预审建议'),
          suggestedRewrite: String(ei.suggestedRewrite),
        });
      }
    }

    const suggestionPayload = {
      ...localReport,
      issues: mergedIssues,
      aiSummaryNote: llmResult.payload?.extraSummary || '',
    };

    const record = await this.aiRepo.save(
      this.aiRepo.create({
        fileId: file.id,
        versionId: version.id,
        docNumber: file.docNumber,
        versionNo: version.versionNo,
        taskType: AiTaskType.PRE_AUDIT,
        confidentialityLevel: file.confidentialityLevel,
        routingChannel: llmResult.routingChannel,
        modelVersion: llmResult.modelVersion,
        promptVersion: 'qms-pre-audit-v1.0',
        blockedPublicCloud: llmResult.blockedPublicCloud,
        suggestionPayload,
        requestedById: operator.id,
        requestedByName: operator.displayName,
      }),
    );

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.AI_SUGGESTION_GENERATED,
      targetType: 'AI_RECORD',
      targetId: record.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      afterSummary: {
        taskType: AiTaskType.PRE_AUDIT,
        score: localReport.score,
        issueCount: mergedIssues.length,
        routingChannel: llmResult.routingChannel,
        blockedPublicCloud: llmResult.blockedPublicCloud,
      },
    });

    return {
      recordId: record.id,
      fileId: file.id,
      versionId: version.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      routingChannel: llmResult.routingChannel,
      modelVersion: llmResult.modelVersion,
      blockedPublicCloud: llmResult.blockedPublicCloud,
      ...suggestionPayload,
    };
  }

  async getCrossReferenceHealth(user: AuthUser) {
    const authorizedSites =
      user.authorizedSiteCodes &&
      user.authorizedSiteCodes.length > 0 &&
      !user.authorizedSiteCodes.includes('ALL')
        ? user.authorizedSiteCodes.map((s) => s.toUpperCase())
        : null;

    const [allFiles, allVersions] = await Promise.all([
      this.fileRepo.find({
        select: [
          'id',
          'docNumber',
          'title',
          'status',
          'department',
          'siteCode',
          'category',
          'currentVersion',
          'currentEffectiveVersionId',
          'workingVersionId',
          'searchText',
          'isoClause',
        ],
        order: { docNumber: 'ASC' },
      }),
      this.versionRepo.find({
        select: ['id', 'fileId', 'textContent', 'createdAt'],
        order: { createdAt: 'DESC' },
      }),
    ]);

    const scopedFiles = authorizedSites
      ? allFiles.filter((f) => authorizedSites.includes((f.siteCode || 'HQ').toUpperCase()))
      : allFiles;

    const versionById = new Map<string, FileVersion>();
    const latestByFile = new Map<string, FileVersion>();
    for (const v of allVersions) {
      versionById.set(v.id, v);
      if (!latestByFile.has(v.fileId)) latestByFile.set(v.fileId, v);
    }

    const docs = scopedFiles.map((f) => {
      const targetVer =
        (f.currentEffectiveVersionId && versionById.get(f.currentEffectiveVersionId)) ||
        (f.workingVersionId && versionById.get(f.workingVersionId)) ||
        latestByFile.get(f.id);
      return {
        id: f.id,
        docNumber: f.docNumber,
        title: f.title,
        status: f.status,
        department: f.department,
        siteCode: f.siteCode || 'HQ',
        category: f.category,
        currentVersion: f.currentVersion,
        text: `${targetVer?.textContent || ''}\n${f.searchText || ''}\n${f.isoClause || ''}`,
      };
    });

    return analyzeCrossReferenceGraph(docs);
  }

  async getFileCrossReferences(fileId: string, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');

    const graph = await this.getCrossReferenceHealth(user);
    const codeUpper = file.docNumber.trim().toUpperCase();

    const outbound = graph.allEdges.filter((e) => e.sourceId === file.id);
    const inbound = graph.allEdges.filter(
      (e) => e.targetFileId === file.id || e.targetCode === codeUpper,
    );
    const externalStandards = graph.externalRefs
      .filter((er) => er.citedBy.some((c) => c.fileId === file.id))
      .map((er) => ({
        standardCode: er.standardCode,
        registeredInEx: er.registeredInEx,
        matchedExDocNumber: er.matchedExDocNumber,
        matchedExFileId: er.matchedExFileId,
      }));

    return {
      fileId: file.id,
      docNumber: file.docNumber,
      title: file.title,
      outbound,
      inbound,
      externalStandards,
      brokenOutboundCount: outbound.filter((e) => e.health !== 'OK').length,
      activeInboundCount: inbound.filter((e) => e.sourceStatus !== FileStatus.OBSOLETE).length,
    };
  }

  async parseSmartIngestDocument(
    uploadedFile: Express.Multer.File,
    options: {
      siteCode?: string;
      confidentialityLevel?: ConfidentialityLevel;
      reservedDocNumbers?: Set<string>;
    },
    operator: AuthUser,
  ) {
    const extracted = await extractRawDocumentContent(
      uploadedFile.buffer,
      uploadedFile.originalname,
    );
    if (!extracted.rawText || extracted.rawText.length < 10) {
      throw new BadRequestException(
        '未能从该文件中提取到足够文本（若为纯扫描图片型 PDF，请先 OCR 转换后再导入）',
      );
    }

    const [processes, orgs, sites, templates, allFiles] = await Promise.all([
      this.processRepo.find({ where: { active: true }, order: { sortOrder: 'ASC' } }),
      this.orgRepo.find({ where: { active: true }, order: { sortOrder: 'ASC' } }),
      this.siteRepo.find({ where: { active: true }, order: { sortOrder: 'ASC' } }),
      this.templateRepo.find({ where: { isActive: true } }),
      this.fileRepo.find({ select: ['id', 'docNumber', 'siteCode', 'docLevel', 'category', 'processCode', 'seqNo'] }),
    ]);

    const departments = orgs.length
      ? orgs.map((o) => o.name)
      : ['质量部', '生产部', '工程工艺部', '采购物流部', '信息与体系部'];

    const localPlan = buildLocalSmartIngestPlan({
      originalName: uploadedFile.originalname,
      rawText: extracted.rawText,
      processes: processes.map((p) => ({
        code: p.code,
        name: p.name,
        fullName: p.fullName,
        group: p.group,
      })),
      departments,
      templates: templates.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        category: t.category,
        requiredSections: t.requiredSections || [],
      })),
      overrideConfidentiality: options.confidentialityLevel,
    });

    const llmResult = await this.llmRouter.callAdvisoryModel({
      confidentialityLevel: localPlan.confidentialityLevel,
      systemPrompt:
        '你是制造业 ISO 9001 / IATF 16949 资深文控专家。请根据存量文件原文提炼精准的体系元数据。严格输出 JSON：{"title":"建议标准标题","isoClause":"对应ISO/IATF条款","summaryNote":"一句话识别依据"}。不要编造不存在的信息。',
      userPrompt: `原文件名：${uploadedFile.originalname}\n可选过程代码：${processes.map((p) => `${p.code}:${p.name}`).join(', ')}\n可选部门：${departments.join(', ')}\n原文前3000字：\n${extracted.rawText.slice(0, 3000)}`,
      localFallback: () => ({
        title: localPlan.title,
        isoClause: localPlan.isoClause,
        summaryNote: '已由本地制造体系知识规则完成层级、过程、部门与标准模板章节自动映射。',
      }),
      operator,
      fileId: 'SMART_INGEST_PREVIEW',
      docNumber: 'PRE-INGEST',
    });

    const finalTitle =
      typeof llmResult.payload?.title === 'string' && llmResult.payload.title.trim().length >= 3
        ? llmResult.payload.title.trim()
        : localPlan.title;
    const finalIsoClause =
      typeof llmResult.payload?.isoClause === 'string' && llmResult.payload.isoClause.trim()
        ? llmResult.payload.isoClause.trim()
        : localPlan.isoClause;

    const siteCode = (
      options.siteCode ||
      sites.find((s) => s.isDefault)?.code ||
      sites[0]?.code ||
      'HQ'
    ).toUpperCase();
    const matchedSite = sites.find((s) => s.code === siteCode);
    const matchedProc = processes.find((p) => p.code === localPlan.processCode);

    const siblings = allFiles.filter(
      (f) =>
        (f.siteCode || 'HQ').toUpperCase() === siteCode &&
        (f.docLevel || f.category).toUpperCase() === localPlan.docLevel &&
        (f.processCode || 'SP07').toUpperCase() === localPlan.processCode,
    );
    let seq = siblings.reduce((m, f) => Math.max(m, f.seqNo || 0), 0) + 1;
    let builtCode = buildFiveSegmentCode({
      siteCode,
      siteName: matchedSite?.name,
      docLevel: localPlan.docLevel,
      processCode: localPlan.processCode,
      processName: matchedProc?.name,
      seq,
    });
    const reserved = options.reservedDocNumbers;
    for (let i = 0; i < 300; i++) {
      const takenInDb = allFiles.some((f) => f.docNumber === builtCode.docNumber);
      const takenInBatch = reserved ? reserved.has(builtCode.docNumber) : false;
      if (!takenInDb && !takenInBatch) break;
      seq += 1;
      builtCode = buildFiveSegmentCode({
        siteCode,
        siteName: matchedSite?.name,
        docLevel: localPlan.docLevel,
        processCode: localPlan.processCode,
        processName: matchedProc?.name,
        seq,
      });
    }
    if (reserved) reserved.add(builtCode.docNumber);

    const matchedTpl = templates.find((t) => t.id === localPlan.suggestedTemplateId);
    const preAudit = runLocalCompliancePreAudit({
      title: finalTitle,
      category: localPlan.category,
      textContent: localPlan.cleanedTextContent,
      requiredSections: matchedTpl?.requiredSections || [],
    });

    return {
      sourceFileName: uploadedFile.originalname,
      sourceFileType: extracted.fileType,
      charCount: extracted.charCount,
      routingChannel: llmResult.routingChannel,
      modelVersion: llmResult.modelVersion,
      blockedPublicCloud: llmResult.blockedPublicCloud,
      summaryNote: llmResult.payload?.summaryNote || '',
      recommended: {
        docNumber: builtCode.docNumber,
        siteCode,
        docLevel: localPlan.docLevel,
        category: localPlan.category,
        processCode: localPlan.processCode,
        seqNo: seq,
        title: finalTitle,
        department: localPlan.department,
        confidentialityLevel: localPlan.confidentialityLevel,
        isoClause: finalIsoClause,
        templateId: localPlan.suggestedTemplateId,
        templateName: localPlan.suggestedTemplateName,
        cleanedTextContent: localPlan.cleanedTextContent,
        rawTextPreview: extracted.rawText.slice(0, 1500),
      },
      sectionCoverage: localPlan.sectionCoverage,
      extractedInternalRefs: localPlan.extractedInternalRefs,
      extractedExternalStandards: localPlan.extractedExternalStandards,
      preAuditPreview: {
        score: preAudit.score,
        riskLevel: preAudit.riskLevel,
        issueCount: preAudit.issues.length,
        summary: preAudit.summary,
      },
    };
  }

  async parseSmartIngestBatch(
    uploadedFiles: Express.Multer.File[],
    options: { siteCode?: string; confidentialityLevel?: ConfidentialityLevel },
    operator: AuthUser,
  ) {
    if (!uploadedFiles || uploadedFiles.length === 0) {
      throw new BadRequestException('请至少选择 1 份 Word (.docx) / PDF (.pdf) / TXT 文件');
    }

    const reservedDocNumbers = new Set<string>();
    const items: {
      index: number;
      sourceFileName: string;
      success: boolean;
      error?: string;
      result?: any;
    }[] = [];

    let parsedCount = 0;

    for (let i = 0; i < uploadedFiles.length; i++) {
      const f = uploadedFiles[i];
      const decodedName = /[^\x00-\x7F]/.test(f.originalname)
        ? f.originalname
        : Buffer.from(f.originalname, 'latin1').toString('utf8');
      const normalizedFile: Express.Multer.File = { ...f, originalname: decodedName };

      try {
        validateUploadedFile(normalizedFile, 'document');
        const result = await this.parseSmartIngestDocument(
          normalizedFile,
          { ...options, reservedDocNumbers },
          operator,
        );
        parsedCount++;
        items.push({ index: i, sourceFileName: decodedName, success: true, result });
      } catch (err: any) {
        items.push({
          index: i,
          sourceFileName: decodedName,
          success: false,
          error: err?.message || '文件解析失败',
        });
      }
    }

    return {
      totalFiles: uploadedFiles.length,
      parsedCount,
      failedCount: uploadedFiles.length - parsedCount,
      items,
    };
  }

  /**
   * 选中文本 AI 规范化润色（密级隔离路由 + 仅生成建议档不直接改写文件）
   */
  async polishClause(
    params: {
      fileId: string;
      versionId?: string;
      selectedText: string;
      mode?: 'ISO_FORMAL' | 'QUANTIFY' | 'CONCISE';
    },
    operator: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: params.fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');

    const version = params.versionId
      ? await this.versionRepo.findOne({ where: { id: params.versionId, fileId: file.id } })
      : await this.versionRepo.findOne({ where: { fileId: file.id }, order: { createdAt: 'DESC' } });

    const raw = String(params.selectedText || '').trim();
    if (!raw) throw new BadRequestException('请先选中需要润色的正文内容');

    const mode = params.mode || 'ISO_FORMAL';
    const modeLabelMap: Record<string, string> = {
      ISO_FORMAL: '改写为 ISO 9001 / IATF 16949 审核级规范条款',
      QUANTIFY: '补全量化公差、频次指标与记录表单要求',
      CONCISE: '精简提炼为一线工位可执行步骤',
    };

    const buildLocalPolish = () => {
      let rewritten = raw;
      const changes: string[] = [];

      const replacements: [RegExp, string, string][] = [
        [/适当|合适|酌情/g, '按《控制计划》规定公差范围', '消除模糊词「适当/酌情」，明确公差依据'],
        [/定期/g, '每班次/每月度（按检验频次规定）', '将「定期」量化为可核查的检验周期'],
        [/及时|尽快/g, '在发现异常后 2 小时内', '将「及时/尽快」明确为可追溯响应时限'],
        [/尽量|尽可能/g, '须确保 100%', '将软性措辞改为强制受控要求'],
        [/大概|大约|左右|差不多/g, '严格控制在规格公差内（±公差限）', '消除估算表述，符合 IATF 16949 量化要求'],
        [/相关人员|有关人员/g, `${file.department}责任岗位操作员/检验员`, '明确具体责任部门与执行岗位'],
        [/有关部门|相关部门/g, `${file.department}及质量部`, '明确职责归口部门'],
        [/抽查/g, '按 GB/T 2828.1 抽样方案执行抽检', '补充抽样检验执行标准'],
        [/做好记录|记一下|留底/g, '如实填写并保存受控记录表单（保存期限不少于 3 年）', '明确成文信息记录与保存要求'],
        [/坏了|有问题|不合格品处理/g, '发现异常或不合格品时，须立即停线隔离标识并按《不合格品控制程序》启动处置', '规范异常处理与隔离闭环描述'],
      ];

      for (const [re, target, note] of replacements) {
        if (re.test(rewritten)) {
          rewritten = rewritten.replace(re, target);
          changes.push(note);
        }
      }

      if (mode === 'QUANTIFY') {
        if (!/记录|表单|台账|报告/.test(rewritten)) {
          rewritten = `${rewritten.replace(/[。；;]*$/, '')}；执行结果须同步登记于对应受控记录表单，由班组长/IPQC 复核签字确认。`;
          changes.push('补充成文信息记录表单与复核签字要求（ISO 9001 7.5）');
        }
        if (!/\d|±|%|mm|N·m|℃|小时|分钟|次/.test(rewritten)) {
          rewritten = `${rewritten}（注：请补充具体量化公差指标，如温度/压力/扭矩及抽检频次）`;
          changes.push('提示补充具体数值公差与抽检频次');
        }
      } else if (mode === 'CONCISE') {
        const sentences = rewritten
          .split(/[。；;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (sentences.length >= 2) {
          rewritten = sentences.map((s, idx) => `${idx + 1}) ${s}。`).join('\n');
          changes.push(`拆分为 ${sentences.length} 条工位清晰执行步骤，便于车间快速阅读`);
        } else {
          rewritten = `1) ${rewritten.replace(/[。]*$/, '')}。\n2) 确认合格并做好工位记录后方可转入下道工序。`;
          changes.push('提炼为标准两步工位确认流');
        }
      } else if (changes.length === 0) {
        if (!/应|须|必须|严禁/.test(rewritten)) {
          rewritten = `${file.department}责任岗位应严格执行：${rewritten.replace(/[。]*$/, '')}，并保留相应受控质量记录以备审核追溯。`;
          changes.push('补充归口岗位主体、强制性条款动词（「应」）及记录追溯要求');
        } else {
          changes.push('原文已较规范，保持核心条款语义并强化受控表达');
        }
      }

      return {
        rewrittenText: rewritten,
        rationale: `已按「${modeLabelMap[mode]}」完成条款合规化润色（本地规则引擎）。`,
        changes,
      };
    };

    const routed = await this.llmRouter.callAdvisoryModel({
      confidentialityLevel: file.confidentialityLevel,
      fileId: file.id,
      docNumber: file.docNumber,
      operator,
      systemPrompt:
        '你是资深 ISO 9001:2015 与 IATF 16949:2016 汽车制造业质量体系文控专家。请将用户提供的口语化或不够规范的体系文件段落改写为严谨、可审核、可执行的中文质量体系条款。必须仅输出合法 JSON：{"rewrittenText":"改写后的完整中文条款","rationale":"一句话说明改写思路","changes":["改写要点1","改写要点2"]}。禁止编造不存在的文件编号，需补充数值公差时用 [待填数值] 占位。',
      userPrompt: `文件编号：${file.docNumber}\n文件标题：${file.title}\n归口部门：${file.department}\n润色模式：${modeLabelMap[mode]}\n\n待润色原文：\n${raw}`,
      localFallback: buildLocalPolish,
    });

    const rewrittenText =
      typeof routed.payload?.rewrittenText === 'string' && routed.payload.rewrittenText.trim()
        ? routed.payload.rewrittenText.trim()
        : buildLocalPolish().rewrittenText;
    const rationale =
      typeof routed.payload?.rationale === 'string' && routed.payload.rationale.trim()
        ? routed.payload.rationale.trim()
        : `已按「${modeLabelMap[mode]}」生成改写建议`;
    const changes: string[] = Array.isArray(routed.payload?.changes)
      ? routed.payload.changes.map((x: any) => String(x)).slice(0, 6)
      : [];

    const aiRec = await this.aiRepo.save(
      this.aiRepo.create({
        taskType: AiTaskType.POLISH_CLAUSE,
        fileId: file.id,
        docNumber: file.docNumber,
        versionId: version?.id || null,
        versionNo: version?.versionNo || file.currentVersion,
        confidentialityLevel: file.confidentialityLevel,
        routingChannel: routed.routingChannel,
        modelVersion: routed.modelVersion,
        promptVersion: 'qms-polish-clause-v1.0',
        blockedPublicCloud: routed.blockedPublicCloud,
        suggestionPayload: { mode, originalText: raw.slice(0, 500), rewrittenText, rationale, changes },
        humanConfirmed: false,
        requestedById: operator.id,
        requestedByName: operator.displayName,
      }),
    );

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.AI_SUGGESTION_GENERATED,
      targetType: 'AI_RECORD',
      targetId: aiRec.id,
      docNumber: file.docNumber,
      versionNo: version?.versionNo,
      afterSummary: {
        taskType: AiTaskType.POLISH_CLAUSE,
        mode,
        routingChannel: routed.routingChannel,
        blockedPublicCloud: routed.blockedPublicCloud,
        inputChars: raw.length,
      },
    });

    return {
      aiRecordId: aiRec.id,
      mode,
      originalText: raw,
      rewrittenText,
      rationale,
      changes,
      routingChannel: routed.routingChannel,
      modelVersion: routed.modelVersion,
      blockedPublicCloud: routed.blockedPublicCloud,
    };
  }
}
