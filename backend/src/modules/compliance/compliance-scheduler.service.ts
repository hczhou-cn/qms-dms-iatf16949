import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Approval, FileVersion, QmsFile, Training } from '../../entities';
import {
  ApprovalStatus,
  AuditAction,
  FileStatus,
  TrainingStatus,
} from '../../common/enums';
import { analyzeCrossReferenceGraph } from '../../common/utils/cross-reference.util';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { RedisService } from '../redis/redis.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser } from '../../common/decorators';

const LATEST_REPORT_REDIS_KEY = 'compliance:latest_report';
const CRON_LOCK_KEY = 'lock:compliance:daily_0830';

export interface ComplianceScanReport {
  scannedAt: string;
  trigger: 'CRON_DAILY_0830' | 'MANUAL';
  triggeredBy: string;
  overdueReviewCount: number;
  dueSoonReviewCount: number;
  overdueTrainingCount: number;
  pendingTrainingCount: number;
  staleApprovalCount: number;
  cascadeLagCount: number;
  brokenRefCount: number;
  auditChainValid: boolean;
  auditTotalRecords: number;
  overdueFiles: { id: string; docNumber: string; title: string; ownerName: string; reviewDate: string; overdueDays: number }[];
  dueSoonFiles: { id: string; docNumber: string; title: string; ownerName: string; reviewDate: string; daysLeft: number }[];
  staleApprovals: { id: string; approvalNo: string; docNumber: string; docTitle: string; pendingDays: number }[];
  notificationSummary: string;
}

/**
 * 生产级定时合规巡检引擎（每日 08:30 自动巡检，支持管理员手动立即触发）
 * 覆盖：复审逾期/临期、培训逾期/未闭环、审批挂起超 3 天、父子血缘待联动、审计哈希链健康检查
 */
@Injectable()
export class ComplianceSchedulerService {
  private readonly logger = new Logger(ComplianceSchedulerService.name);
  private latestReport: ComplianceScanReport | null = null;

  constructor(
    @InjectRepository(QmsFile) private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion) private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(Training) private readonly trainingRepo: Repository<Training>,
    @InjectRepository(Approval) private readonly approvalRepo: Repository<Approval>,
    private readonly auditService: AuditService,
    private readonly settingsService: SettingsService,
    private readonly redisService: RedisService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Cron('0 30 8 * * *')
  async handleDailyCron() {
    // 多副本集群防重入分布式锁（仅一台副本执行每日 08:30 巡检与企微日报推送）
    const lockToken = await this.redisService.acquireLock(CRON_LOCK_KEY, 120_000);
    if (!lockToken) {
      this.logger.log('Daily 08:30 compliance patrol already acquired by another replica; skipping.');
      return;
    }
    try {
      this.logger.log('Running scheduled daily 08:30 QMS compliance patrol (lock acquired)...');
      await this.runComplianceScan('CRON_DAILY_0830');
    } finally {
      await this.redisService.releaseLock(CRON_LOCK_KEY, lockToken);
    }
  }

  async getLatestReport(): Promise<ComplianceScanReport> {
    const cached = await this.redisService.getJson<ComplianceScanReport>(LATEST_REPORT_REDIS_KEY);
    if (cached) {
      this.latestReport = cached;
      return cached;
    }
    if (!this.latestReport) {
      return this.runComplianceScan('MANUAL', undefined, false);
    }
    return this.latestReport;
  }

  async runComplianceScan(
    trigger: 'CRON_DAILY_0830' | 'MANUAL' = 'MANUAL',
    operator?: AuthUser,
    writeAudit = true,
  ): Promise<ComplianceScanReport> {
    // 精简列投影查询，避免巡检把大体积 richContent/formatCheckReport 拉入 Node 内存导致 OOM
    const [files, versions, trainings, approvals, publicCfg, chain] = await Promise.all([
      this.fileRepo.find({
        select: [
          'id',
          'docNumber',
          'title',
          'status',
          'ownerName',
          'reviewDate',
          'cascadeAlert',
          'cascadeTaskNo',
          'siteCode',
          'department',
          'category',
          'currentVersion',
          'currentEffectiveVersionId',
          'workingVersionId',
          'searchText',
        ],
      }),
      this.versionRepo.find({
        select: ['id', 'fileId', 'textContent', 'createdAt'],
        order: { createdAt: 'DESC' },
      }),
      this.trainingRepo.find({
        select: ['id', 'status', 'dueDate'],
      }),
      this.approvalRepo.find({
        select: ['id', 'approvalNo', 'docNumber', 'docTitle', 'status', 'createdAt'],
        where: { status: ApprovalStatus.PENDING },
      }),
      this.settingsService.getPublicConfig(),
      this.auditService.verifyChain(false),
    ]);

    // 全库交叉引用与死链体检
    const verById = new Map<string, FileVersion>();
    const latestVerByFile = new Map<string, FileVersion>();
    for (const v of versions) {
      verById.set(v.id, v);
      if (!latestVerByFile.has(v.fileId)) latestVerByFile.set(v.fileId, v);
    }
    const crossRefGraph = analyzeCrossReferenceGraph(
      files.map((f) => {
        const v =
          (f.currentEffectiveVersionId && verById.get(f.currentEffectiveVersionId)) ||
          (f.workingVersionId && verById.get(f.workingVersionId)) ||
          latestVerByFile.get(f.id);
        return {
          id: f.id,
          docNumber: f.docNumber,
          title: f.title,
          status: f.status,
          department: f.department,
          siteCode: f.siteCode || 'HQ',
          category: f.category,
          currentVersion: f.currentVersion,
          text: `${v?.textContent || ''}\n${f.searchText || ''}`,
        };
      }),
    );
    const brokenRefCount = crossRefGraph.summary.totalBrokenCount;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();
    const warnDays = publicCfg.reviewWarningDays || 30;

    const overdueFiles: ComplianceScanReport['overdueFiles'] = [];
    const dueSoonFiles: ComplianceScanReport['dueSoonFiles'] = [];
    let cascadeLagCount = 0;

    for (const f of files) {
      if (f.cascadeAlert && !f.cascadeTaskNo) cascadeLagCount++;
      if (f.status !== FileStatus.EFFECTIVE || !f.reviewDate) continue;
      const target = new Date(f.reviewDate);
      target.setHours(0, 0, 0, 0);
      const diffDays = Math.round((target.getTime() - todayMs) / 86400000);
      if (diffDays < 0) {
        overdueFiles.push({
          id: f.id,
          docNumber: f.docNumber,
          title: f.title,
          ownerName: f.ownerName,
          reviewDate: f.reviewDate,
          overdueDays: Math.abs(diffDays),
        });
      } else if (diffDays <= warnDays) {
        dueSoonFiles.push({
          id: f.id,
          docNumber: f.docNumber,
          title: f.title,
          ownerName: f.ownerName,
          reviewDate: f.reviewDate,
          daysLeft: diffDays,
        });
      }
    }

    const pendingTrainings = trainings.filter((t) => t.status !== TrainingStatus.PASSED);
    const overdueTrainings = pendingTrainings.filter((t) => {
      if (!t.dueDate) return false;
      const due = new Date(t.dueDate);
      due.setHours(0, 0, 0, 0);
      return due.getTime() < todayMs;
    });

    const staleApprovals: ComplianceScanReport['staleApprovals'] = [];
    for (const ap of approvals) {
      const pendingDays = Math.floor((Date.now() - new Date(ap.createdAt).getTime()) / 86400000);
      if (pendingDays >= 3) {
        staleApprovals.push({
          id: ap.id,
          approvalNo: ap.approvalNo,
          docNumber: ap.docNumber,
          docTitle: ap.docTitle,
          pendingDays,
        });
      }
    }

    const notificationSummary =
      `【QMS-DMS 每日合规巡检日报】复审逾期 ${overdueFiles.length} 份、${warnDays}天内待复审 ${dueSoonFiles.length} 份、` +
      `待闭环培训 ${pendingTrainings.length} 人次（逾期 ${overdueTrainings.length}）、超 3 日挂起审批 ${staleApprovals.length} 单、` +
      `父子待联动 ${cascadeLagCount} 份、引用死链 ${brokenRefCount} 处；审计链状态：${chain.valid ? '完整无篡改' : '异常警报'}。`;

    const report: ComplianceScanReport = {
      scannedAt: new Date().toISOString(),
      trigger,
      triggeredBy: operator?.displayName || '系统定时调度器 (08:30 Cron)',
      overdueReviewCount: overdueFiles.length,
      dueSoonReviewCount: dueSoonFiles.length,
      overdueTrainingCount: overdueTrainings.length,
      pendingTrainingCount: pendingTrainings.length,
      staleApprovalCount: staleApprovals.length,
      cascadeLagCount,
      brokenRefCount,
      auditChainValid: chain.valid,
      auditTotalRecords: chain.totalRecords,
      overdueFiles: overdueFiles.sort((a, b) => b.overdueDays - a.overdueDays).slice(0, 20),
      dueSoonFiles: dueSoonFiles.sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 20),
      staleApprovals,
      notificationSummary,
    };

    this.latestReport = report;
    await this.redisService.setJson(LATEST_REPORT_REDIS_KEY, report, 86400 * 7);

    if (writeAudit) {
      await this.auditService.append({
        operatorId: operator?.id || 'SYSTEM_CRON',
        operatorName: operator?.displayName || '系统定时合规巡检',
        operatorRoles: operator?.roles || ['SYSTEM'],
        action: AuditAction.COMPLIANCE_SCAN_EXECUTED,
        targetType: 'COMPLIANCE_SCAN',
        targetId: 'DAILY_PATROL',
        afterSummary: {
          trigger,
          overdueReviewCount: report.overdueReviewCount,
          dueSoonReviewCount: report.dueSoonReviewCount,
          pendingTrainingCount: report.pendingTrainingCount,
          staleApprovalCount: report.staleApprovalCount,
          cascadeLagCount: report.cascadeLagCount,
          auditChainValid: report.auditChainValid,
        },
      });

      const notifyFlag = await this.settingsService.getRawValue('notify_on_compliance_patrol');
      if (notifyFlag !== 'false') {
        await this.notificationsService
          .dispatchAlert({
            eventType: 'DAILY_COMPLIANCE_PATROL',
            title: 'QMS-DMS 质量体系每日合规巡检日报',
            markdown:
              `> 巡检方式：${trigger === 'CRON_DAILY_0830' ? '每日 08:30 定时巡检' : `手动巡检 (${report.triggeredBy})`}\n` +
              `> 复审逾期：**${report.overdueReviewCount}** 份 · 临期复审：**${report.dueSoonReviewCount}** 份\n` +
              `> 待闭环培训：**${report.pendingTrainingCount}** 人次（逾期 ${report.overdueTrainingCount}）\n` +
              `> 超 3 日挂起审批：**${report.staleApprovalCount}** 单 · 父子待联动：**${report.cascadeLagCount}** 份\n` +
              `> 不可篡改审计链：**${report.auditChainValid ? `完整无篡改 (${report.auditTotalRecords} 条)` : '异常警报'}**`,
            operator,
            writeAudit: true,
          })
          .catch((err) => this.logger.warn(`Patrol alert dispatch error: ${err?.message}`));
      }
    }

    return report;
  }
}
