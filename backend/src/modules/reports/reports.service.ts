import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import archiver from 'archiver';
import * as XLSX from 'xlsx';
import { PassThrough } from 'stream';
import {
  AiRecord,
  Approval,
  AuditLog,
  FileVersion,
  QmsFile,
  Role,
  Template,
  Training,
  User,
} from '../../entities';
import {
  ApprovalStatus,
  AuditAction,
  CONFIDENTIALITY_LABELS,
  FILE_CATEGORY_LABELS,
  FILE_STATUS_LABELS,
  FileCategory,
  FileStatus,
  RoleCode,
  TRAINING_STATUS_LABELS,
  TrainingStatus,
} from '../../common/enums';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { AuthUser } from '../../common/decorators';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(QmsFile) private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion) private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(Approval) private readonly approvalRepo: Repository<Approval>,
    @InjectRepository(Training) private readonly trainingRepo: Repository<Training>,
    @InjectRepository(AuditLog) private readonly auditRepo: Repository<AuditLog>,
    @InjectRepository(AiRecord) private readonly aiRepo: Repository<AiRecord>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Role) private readonly roleRepo: Repository<Role>,
    @InjectRepository(Template) private readonly templateRepo: Repository<Template>,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
  ) {}

  private reviewAlertOf(file: QmsFile): 'OVERDUE' | 'DUE_SOON' | 'OK' {
    if (!file.reviewDate || file.status !== FileStatus.EFFECTIVE) return 'OK';
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(file.reviewDate);
    target.setHours(0, 0, 0, 0);
    const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
    if (diff < 0) return 'OVERDUE';
    if (diff <= 30) return 'DUE_SOON';
    return 'OK';
  }

  /**
   * 5大可视化视图统一聚合数据（根据角色按需返回视图数据）
   */
  async getDashboard(view: string, user: AuthUser) {
    const [files, approvals, trainings, users, templates] = await Promise.all([
      this.fileRepo.find({ order: { updatedAt: 'DESC' } }),
      this.approvalRepo.find({ order: { createdAt: 'DESC' } }),
      this.trainingRepo.find({ order: { createdAt: 'DESC' } }),
      this.userRepo.find(),
      this.templateRepo.find(),
    ]);

    const effectiveFiles = files.filter((f) => f.status === FileStatus.EFFECTIVE);
    const obsoleteFiles = files.filter((f) => f.status === FileStatus.OBSOLETE);
    const inReviewFiles = files.filter((f) => f.status === FileStatus.IN_REVIEW);
    const draftFiles = files.filter((f) => f.status === FileStatus.DRAFT);
    const overdueFiles = effectiveFiles.filter((f) => this.reviewAlertOf(f) === 'OVERDUE');
    const dueSoonFiles = effectiveFiles.filter((f) => this.reviewAlertOf(f) === 'DUE_SOON');

    // 类别分布
    const categoryStats = Object.values(FileCategory).map((cat) => ({
      category: cat,
      label: FILE_CATEGORY_LABELS[cat],
      effective: effectiveFiles.filter((f) => f.category === cat).length,
      total: files.filter((f) => f.category === cat).length,
    }));

    // 近6个月受控文件发布/修订趋势
    const months: string[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const versions = await this.versionRepo.find();
    const monthlyTrend = months.map((m) => ({
      month: m,
      published: versions.filter((v) => v.effectiveAt?.startsWith(m)).length,
      obsoleted: versions.filter((v) => v.obsoletedAt?.startsWith(m)).length,
      created: versions.filter((v) =>
        new Date(v.createdAt).toISOString().startsWith(m),
      ).length,
    }));

    // 视图 1：外审视图（只读：受控体系清单、有效版本、审计追踪、一键导出证据包）
    if (view === 'auditor') {
      const chainStatus = await this.auditService.verifyChain();
      const recentAudits = await this.auditService.query({ limit: 40 });
      const totalTrainings = trainings.length;
      const passedTrainings = trainings.filter(
        (t) => t.status === TrainingStatus.PASSED,
      ).length;

      return {
        view: 'auditor',
        readOnly: true,
        summary: {
          effectiveCount: effectiveFiles.length,
          obsoleteCount: obsoleteFiles.length,
          overdueCount: overdueFiles.length,
          approvalSignedCount: approvals.filter(
            (a) => a.status === ApprovalStatus.APPROVED && Boolean(a.signatureHash),
          ).length,
          trainingComplianceRate:
            totalTrainings === 0
              ? 100
              : Math.round((passedTrainings / totalTrainings) * 100),
          auditChainValid: chainStatus.valid,
          auditTotalRecords: chainStatus.totalRecords,
        },
        chainStatus,
        controlledMasterList: [...effectiveFiles, ...obsoleteFiles].map((f) => ({
          id: f.id,
          docNumber: f.docNumber,
          title: f.title,
          category: f.category,
          categoryLabel: FILE_CATEGORY_LABELS[f.category],
          department: f.department,
          currentVersion: f.currentVersion,
          status: f.status,
          statusLabel: FILE_STATUS_LABELS[f.status],
          effectiveDate: f.effectiveDate,
          reviewDate: f.reviewDate,
          reviewAlert: this.reviewAlertOf(f),
          isoClause: f.isoClause,
          confidentialityLevel: f.confidentialityLevel,
        })),
        recentAudits,
        categoryStats,
      };
    }

    // 视图 2：质量管理者视图（待评审、待复审、逾期、作废统计、月度趋势）
    if (view === 'quality_manager') {
      const pendingApprovals = approvals.filter(
        (a) => a.status === ApprovalStatus.PENDING,
      );
      return {
        view: 'quality_manager',
        summary: {
          totalFiles: files.length,
          effectiveCount: effectiveFiles.length,
          inReviewCount: inReviewFiles.length + pendingApprovals.length,
          dueSoonCount: dueSoonFiles.length,
          overdueCount: overdueFiles.length,
          obsoleteCount: obsoleteFiles.length,
          draftCount: draftFiles.length,
        },
        overdueFiles,
        dueSoonFiles,
        pendingApprovals,
        categoryStats,
        monthlyTrend,
      };
    }

    // 视图 3：部门负责人视图（本部门文件、待我评审/批准、本部门培训完成率）
    if (view === 'dept_manager') {
      const deptFiles = files.filter(
        (f) =>
          f.department === user.department ||
          (f.distributionScope || []).includes(user.department),
      );
      const deptPendingApprovals = approvals.filter(
        (a) => a.status === ApprovalStatus.PENDING,
      );
      const deptTrainings = trainings.filter((t) => t.department === user.department);
      const deptPassed = deptTrainings.filter(
        (t) => t.status === TrainingStatus.PASSED,
      ).length;

      return {
        view: 'dept_manager',
        department: user.department,
        summary: {
          deptFileCount: deptFiles.length,
          deptEffectiveCount: deptFiles.filter((f) => f.status === FileStatus.EFFECTIVE)
            .length,
          pendingReviewCount: deptPendingApprovals.length,
          deptOverdueCount: deptFiles.filter(
            (f) => this.reviewAlertOf(f) === 'OVERDUE',
          ).length,
          deptTrainingPassRate:
            deptTrainings.length === 0
              ? 100
              : Math.round((deptPassed / deptTrainings.length) * 100),
        },
        deptFiles: deptFiles.map((f) => ({ ...f, reviewAlert: this.reviewAlertOf(f) })),
        pendingApprovals: deptPendingApprovals,
        deptTrainings,
      };
    }

    // 视图 4：员工培训视图（待读文件、已读/未读、考试状态、当前岗位有效文件）
    if (view === 'employee') {
      const myTrainings = trainings.filter((t) => t.userId === user.id);
      const myEffectiveFiles = effectiveFiles.filter((f) => {
        const scope = f.distributionScope || ['ALL'];
        return (
          scope.includes('ALL') ||
          scope.includes('全员') ||
          scope.includes(user.department) ||
          f.department === user.department
        );
      });

      return {
        view: 'employee',
        department: user.department,
        summary: {
          effectiveReadableCount: myEffectiveFiles.length,
          notStartedCount: myTrainings.filter(
            (t) => t.status === TrainingStatus.NOT_STARTED,
          ).length,
          pendingExamCount: myTrainings.filter(
            (t) => t.status === TrainingStatus.PENDING_EXAM || t.status === TrainingStatus.READ,
          ).length,
          passedCount: myTrainings.filter((t) => t.status === TrainingStatus.PASSED)
            .length,
        },
        myTrainings,
        myEffectiveFiles,
      };
    }

    // 视图 5：管理员视图（全库统计、权限、审计日志、存储与AI统计）
    const [roles, chainStatus, recentAudits, aiRecords] = await Promise.all([
      this.roleRepo.find(),
      this.auditService.verifyChain(),
      this.auditService.query({ limit: 50 }),
      this.aiRepo.find({ order: { createdAt: 'DESC' }, take: 50 }),
    ]);

    return {
      view: 'admin',
      summary: {
        totalFiles: files.length,
        effectiveCount: effectiveFiles.length,
        obsoleteCount: obsoleteFiles.length,
        totalUsers: users.length,
        activeUsers: users.filter((u) => u.active).length,
        totalTemplates: templates.length,
        totalAuditLogs: chainStatus.totalRecords,
        auditChainValid: chainStatus.valid,
        aiRecordsCount: aiRecords.length,
        aiPublicCloudBlockedCount: aiRecords.filter((r) => r.blockedPublicCloud).length,
      },
      storageInfo: this.storageService.getStorageBackendInfo(),
      chainStatus,
      roles,
      categoryStats,
      monthlyTrend,
      recentAudits,
    };
  }

  /**
   * 外审一键导出证据包（ZIP：受控总账Excel + 不可篡改审计追踪链 + 审批电子签名存证 + 培训闭环记录 + AI建议确认存档 + 外审HTML报告）
   */
  async buildEvidencePackageZip(user: AuthUser): Promise<Buffer> {
    const [files, versions, approvals, trainings, aiRecords, auditLogs, chainStatus] =
      await Promise.all([
        this.fileRepo.find({ order: { docNumber: 'ASC' } }),
        this.versionRepo.find({ order: { createdAt: 'ASC' } }),
        this.approvalRepo.find({ order: { createdAt: 'ASC' } }),
        this.trainingRepo.find({ order: { createdAt: 'ASC' } }),
        this.aiRepo.find({ order: { createdAt: 'ASC' } }),
        this.auditRepo.find({ order: { seqNo: 'ASC' } }),
        this.auditService.verifyChain(),
      ]);

    const exportedAt = new Date().toISOString();

    // 仅普通员工禁止导出外审包；外审员即使只读也允许导出（并在审计中记录）
    // 注意：外审员调用的是 GET 导出接口，依然写入审计留证
    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.EVIDENCE_PACK_EXPORTED,
      targetType: 'EVIDENCE_PACKAGE',
      targetId: 'EXTERNAL_AUDIT_ZIP',
      afterSummary: {
        exportedAt,
        filesCount: files.length,
        versionsCount: versions.length,
        approvalsCount: approvals.length,
        trainingsCount: trainings.length,
        auditLogsCount: auditLogs.length,
        chainValid: chainStatus.valid,
      },
    });

    // 构建多工作表 Excel 总账
    const wb = XLSX.utils.book_new();
    const effectiveRows = files
      .filter((f) => f.status === FileStatus.EFFECTIVE)
      .map((f) => ({
        文件编号: f.docNumber,
        文件标题: f.title,
        类别: FILE_CATEGORY_LABELS[f.category],
        适用部门: f.department,
        当前有效版本: f.currentVersion,
        状态: FILE_STATUS_LABELS[f.status],
        生效日期: f.effectiveDate || '-',
        复审日期: f.reviewDate || '-',
        复审预警: this.reviewAlertOf(f),
        分发范围: (f.distributionScope || []).join('、'),
        密级: CONFIDENTIALITY_LABELS[f.confidentialityLevel],
        适用标准条款: f.isoClause || '-',
      }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(effectiveRows.length ? effectiveRows : [{ 说明: '暂无有效文件' }]),
      '有效受控文件清单',
    );

    const obsoleteRows = versions
      .filter((v) => v.status === FileStatus.OBSOLETE)
      .map((v) => {
        const parent = files.find((f) => f.id === v.fileId);
        return {
          文件编号: parent?.docNumber || '-',
          文件标题: parent?.title || '-',
          作废版本号: v.versionNo,
          原起草人: v.creatorName,
          原批准人: v.approvedByName || '-',
          作废时间: v.obsoletedAt || '-',
          作废原因: v.obsoleteReason || '-',
        };
      });
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(obsoleteRows.length ? obsoleteRows : [{ 说明: '暂无作废记录' }]),
      '作废版本归档清单',
    );

    const approvalRows = approvals.map((a) => ({
      关联单号: a.approvalNo,
      外部审批流单号: a.externalApprovalNo,
      外部系统: a.externalSystem,
      文件编号: a.docNumber,
      版本: a.versionNo,
      起草人: a.drafterName,
      批准人: a.approverName || '-',
      结果: a.status,
      审批意见: a.comment || '-',
      电子签名存证哈希: a.signatureHash || '-',
      决裁时间: a.decidedAt || '-',
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(approvalRows.length ? approvalRows : [{ 说明: '暂无审批记录' }]),
      '审批与电子签名存证',
    );

    const trainingRows = trainings.map((t) => ({
      文件编号: t.docNumber,
      文件标题: t.docTitle,
      版本: t.versionNo,
      受训人员: t.userName,
      部门: t.department,
      状态: TRAINING_STATUS_LABELS[t.status],
      是否考试: t.requireExam ? '是' : '否',
      考核分数: t.examScore ?? '-',
      阅读时间: t.readAt || '-',
      通过时间: t.passedAt || '-',
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(trainingRows.length ? trainingRows : [{ 说明: '暂无培训记录' }]),
      '培训闭环追踪表',
    );

    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    // 构建可打印 HTML 外审总览报告
    const htmlReport = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>ISO 9001 / IATF 16949 外审文件控制证据包报告</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #1e293b; padding: 32px; max-width: 1100px; margin: 0 auto; }
  h1 { color: #0f172a; border-bottom: 3px solid #1d4ed8; padding-bottom: 10px; }
  h2 { color: #1e40af; margin-top: 28px; }
  .meta { background: #f1f5f9; padding: 16px; border-radius: 8px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; font-size: 13px; }
  .badge-ok { background: #dcfce7; color: #166534; padding: 2px 8px; border-radius: 4px; font-weight: bold; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; }
  th { background: #e2e8f0; }
</style>
</head>
<body>
  <h1>质量体系文件文控系统 — 外审证据包总览报告</h1>
  <div class="meta">
    <div><strong>导出时间：</strong>${exportedAt}</div>
    <div><strong>导出人：</strong>${user.displayName} (${user.roles.join(',')})</div>
    <div><strong>审计哈希链校验：</strong><span class="badge-ok">${chainStatus.valid ? '完整无篡改 (VALID)' : '校验异常'}</span></div>
    <div><strong>当前有效受控文件：</strong>${effectiveRows.length} 份</div>
    <div><strong>已归档作废版本：</strong>${obsoleteRows.length} 个</div>
    <div><strong>审计日志总数：</strong>${chainStatus.totalRecords} 条</div>
  </div>
  <h2>一、当前有效受控文件清单 (Master Controlled List)</h2>
  <table>
    <thead><tr><th>编号</th><th>标题</th><th>类别</th><th>部门</th><th>有效版本</th><th>生效日期</th><th>复审日期</th><th>条款</th></tr></thead>
    <tbody>
      ${effectiveRows.map((r) => `<tr><td>${r.文件编号}</td><td>${r.文件标题}</td><td>${r.类别}</td><td>${r.适用部门}</td><td>${r.当前有效版本}</td><td>${r.生效日期}</td><td>${r.复审日期}</td><td>${r.适用标准条款}</td></tr>`).join('')}
    </tbody>
  </table>
  <h2>二、审批电子签名与职责分离 (SoD) 存证</h2>
  <table>
    <thead><tr><th>关联单号</th><th>外部审批单号</th><th>文件/版本</th><th>起草人</th><th>批准人</th><th>结果</th><th>签名存证哈希</th></tr></thead>
    <tbody>
      ${approvals.map((a) => `<tr><td>${a.approvalNo}</td><td>${a.externalApprovalNo}</td><td>${a.docNumber} ${a.versionNo}</td><td>${a.drafterName}</td><td>${a.approverName || '-'}</td><td>${a.status}</td><td><code>${a.signatureHash || '-'}</code></td></tr>`).join('')}
    </tbody>
  </table>
  <h2>三、AI 辅助建议与人工确认存档（合规红线：AI仅出建议档）</h2>
  <table>
    <thead><tr><th>文件/版本</th><th>任务类型</th><th>密级</th><th>阻断公有云</th><th>模型与路由</th><th>提示词版本</th><th>人工确认</th></tr></thead>
    <tbody>
      ${aiRecords.map((r) => `<tr><td>${r.docNumber} ${r.versionNo || ''}</td><td>${r.taskType}</td><td>${r.confidentialityLevel}</td><td>${r.blockedPublicCloud ? '是（本地隔离）' : '否'}</td><td>${r.routingChannel} / ${r.modelVersion}</td><td>${r.promptVersion}</td><td>${r.humanConfirmed ? `已确认 (${r.confirmedByName})` : '待确认'}</td></tr>`).join('')}
    </tbody>
  </table>
</body>
</html>`;

    const summaryTxt = [
      '========================================================================',
      'QMS-DMS 质量体系文件文控系统 - ISO 9001 / IATF 16949 外审一键证据包',
      '========================================================================',
      `导出时间: ${exportedAt}`,
      `导出人员: ${user.displayName} (${user.roles.join(', ')})`,
      `有效文件数: ${effectiveRows.length}`,
      `作废归档版本数: ${obsoleteRows.length}`,
      `外部审批同步存证数: ${approvals.length}`,
      `员工培训追踪记录数: ${trainings.length}`,
      `AI建议与人工确认存档数: ${aiRecords.length}`,
      `不可篡改审计追踪总条数: ${chainStatus.totalRecords}`,
      `SHA-256 哈希链校验结果: ${chainStatus.valid ? 'PASS (完整无篡改)' : 'FAIL'}`,
      `当前链尾哈希 (Head Hash): ${chainStatus.headHash || 'N/A'}`,
      '========================================================================',
    ].join('\n');

    return new Promise<Buffer>((resolve, reject) => {
      const archive = archiver('zip', { zlib: { level: 9 } });
      const stream = new PassThrough();
      const chunks: Buffer[] = [];

      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
      archive.on('error', reject);

      archive.pipe(stream);
      archive.append(summaryTxt, { name: '00_外审证据包说明与哈希链校验报告.txt' });
      archive.append(xlsxBuf, { name: '01_受控文件总台账清单.xlsx' });
      archive.append(JSON.stringify({ chainStatus, logs: auditLogs }, null, 2), {
        name: '02_不可篡改审计追踪链.json',
      });
      archive.append(JSON.stringify(approvals, null, 2), {
        name: '03_审批签名与外部单号存证.json',
      });
      archive.append(JSON.stringify(trainings, null, 2), {
        name: '04_员工培训闭环记录.json',
      });
      archive.append(JSON.stringify(aiRecords, null, 2), {
        name: '05_AI建议与人工确认存档.json',
      });
      archive.append(htmlReport, { name: '06_外审总览可视化报告.html' });
      archive.finalize();
    });
  }
}
