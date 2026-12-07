import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { FileVersion, QmsFile, User } from '../../entities';
import {
  ALLOWED_VERSION_TRANSITIONS,
  AuditAction,
  FILE_STATUS_LABELS,
  FileCategory,
  FileStatus,
  RoleCode,
} from '../../common/enums';
import { incrementVersion } from '../../common/utils/crypto.util';
import { AuditService } from '../audit/audit.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { TrainingsService } from '../trainings/trainings.service';
import { SettingsService } from '../settings/settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser } from '../../common/decorators';

export function computeReviewAlert(file: QmsFile): {
  reviewAlert: 'OVERDUE' | 'DUE_SOON' | 'OK';
  daysUntilReview: number | null;
} {
  if (!file.reviewDate || file.status !== FileStatus.EFFECTIVE) {
    return { reviewAlert: 'OK', daysUntilReview: null };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(file.reviewDate);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return { reviewAlert: 'OVERDUE', daysUntilReview: diffDays };
  if (diffDays <= 30) return { reviewAlert: 'DUE_SOON', daysUntilReview: diffDays };
  return { reviewAlert: 'OK', daysUntilReview: diffDays };
}

@Injectable()
export class FilesLifecycleService {
  constructor(
    @InjectRepository(QmsFile)
    private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion)
    private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly approvalsService: ApprovalsService,
    private readonly trainingsService: TrainingsService,
    private readonly settingsService: SettingsService,
    private readonly notificationsService: NotificationsService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * 为受父程序升版影响的下游文件下达联动修订任务（写入审计追踪）
   */
  async createCascadeTask(fileId: string, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');

    if (file.cascadeTaskNo) {
      return { file, alreadyExists: true };
    }

    const taskNo = `REV-LINK-${new Date().toISOString().slice(0, 4)}-${Math.floor(100 + Math.random() * 899)}`;
    file.cascadeTaskNo = taskNo;
    await this.fileRepo.save(file);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FILE_UPDATED,
      targetType: 'FILE',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: file.currentVersion,
      afterSummary: {
        cascadeTaskNo: taskNo,
        cascadeAlert: file.cascadeAlert,
        assignedOwner: file.ownerName,
      },
    });

    return { file, taskNo };
  }

  /**
   * 状态机流转：草稿 (DRAFT) → 评审中 (IN_REVIEW)
   * 强制自动检查模板格式缺项，保存 7 步审批人员与培训对象，合并附带四阶表单一起推送至企业内部审批系统
   */
  async submitForReview(
    fileId: string,
    versionId: string,
    dto: {
      externalApprovalNo?: string;
      externalSystem?: string;
      changeSummary?: string;
      workflowSteps?: Record<string, string[]>;
      bundledFormIds?: string[];
      distributionScope?: string[];
      trainingExtraUserIds?: string[];
      requireTrainingBeforeEffective?: boolean;
      requireTrainingExam?: boolean;
    },
    user: AuthUser,
    runFormatCheck: () => Promise<{ passed: boolean; missingItems: any[]; score?: number }>,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({ where: { id: versionId, fileId } });
    if (!version) throw new NotFoundException('版本不存在');

    if (!ALLOWED_VERSION_TRANSITIONS[version.status]?.includes(FileStatus.IN_REVIEW)) {
      throw new BadRequestException(
        `状态机红线：当前版本状态为 ${FILE_STATUS_LABELS[version.status]}，仅“草稿”状态可提交评审`,
      );
    }

    // 提交时自动检查模板格式缺项
    const formatReport = await runFormatCheck();
    if (!formatReport.passed) {
      throw new BadRequestException({
        message: '提交拦截：模板格式自动检查未通过，请补齐以下缺项后再提交评审',
        missingItems: formatReport.missingItems,
        formatReport,
      });
    }

    // 保存提交前确认的分发/培训对象及默认 7 步审批路线（后续升版自动继承）
    let fileChanged = false;
    if (Array.isArray(dto.distributionScope) && dto.distributionScope.length > 0) {
      file.distributionScope = dto.distributionScope;
      fileChanged = true;
    }
    if (Array.isArray(dto.trainingExtraUserIds)) {
      file.trainingExtraUserIds = dto.trainingExtraUserIds;
      fileChanged = true;
    }
    if (dto.requireTrainingBeforeEffective !== undefined) {
      file.requireTrainingBeforeEffective = Boolean(dto.requireTrainingBeforeEffective);
      fileChanged = true;
    }
    if (dto.requireTrainingExam !== undefined) {
      file.requireTrainingExam = Boolean(dto.requireTrainingExam);
      fileChanged = true;
    }
    if (dto.workflowSteps && Object.keys(dto.workflowSteps).length > 0) {
      file.defaultWorkflowConfig = dto.workflowSteps;
      // 将审批参与人同步加入 reviewerIds，确保各节点审批人在评审阶段具备查阅权限
      const allParticipants = new Set<string>(file.reviewerIds || []);
      for (const ids of Object.values(dto.workflowSteps)) {
        if (Array.isArray(ids)) ids.forEach((id) => allParticipants.add(id));
      }
      file.reviewerIds = Array.from(allParticipants);
      version.reviewerIds = file.reviewerIds;
      fileChanged = true;
    }

    if (dto.changeSummary) {
      version.changeSummary = dto.changeSummary;
    }

    // 收集一并合并提交的附带四阶表单 (FM) 草稿（仅一/二/三阶主文件可附带合并）
    const bundledTargets: { file: QmsFile; version: FileVersion }[] = [];
    if (
      [FileCategory.QM, FileCategory.QP, FileCategory.WI].includes(file.category) &&
      Array.isArray(dto.bundledFormIds) &&
      dto.bundledFormIds.length > 0
    ) {
      for (const formId of dto.bundledFormIds) {
        const formFile = await this.fileRepo.findOne({
          where: { id: formId, parentFileId: file.id, category: FileCategory.FM },
        });
        if (!formFile || !formFile.workingVersionId) continue;
        const formVer = await this.versionRepo.findOne({
          where: { id: formFile.workingVersionId, fileId: formFile.id },
        });
        if (formVer && formVer.status === FileStatus.DRAFT) {
          bundledTargets.push({ file: formFile, version: formVer });
        }
      }
    }

    const rawMode = (await this.settingsService.getRawValue('approval_workflow_mode')).trim();
    const workflowMode: 'INTERNAL_QMS' | 'EXTERNAL_OA' =
      rawMode === 'INTERNAL_QMS' ? 'INTERNAL_QMS' : 'EXTERNAL_OA';
    const defaultExternalSys =
      (await this.settingsService.getRawValue('default_approval_system')).trim() ||
      'EXTERNAL_OA_WEBHOOK';

    const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand4 = Math.floor(1000 + Math.random() * 9000);
    const extNo =
      workflowMode === 'INTERNAL_QMS'
        ? `INT-${dateTag}-${rand4}`
        : dto.externalApprovalNo?.trim() || `OA-${dateTag}-${rand4}`;

    // 先构建并校验 7 步审批流（含 SoD 批准人拦截），校验通过后再推进状态机
    const approval = await this.approvalsService.createExternalLink({
      file,
      version,
      externalApprovalNo: extNo,
      externalSystem:
        workflowMode === 'INTERNAL_QMS'
          ? 'QMS_INTERNAL'
          : dto.externalSystem || defaultExternalSys,
      workflowMode,
      submitter: user,
      workflowSteps: dto.workflowSteps,
      bundledItems: bundledTargets.map((b) => ({
        fileId: b.file.id,
        versionId: b.version.id,
        docNumber: b.file.docNumber,
        title: b.file.title,
        versionNo: b.version.versionNo,
        category: b.file.category,
      })),
    });

    const beforeStatus = version.status;
    version.status = FileStatus.IN_REVIEW;
    await this.versionRepo.save(version);

    if (!file.currentEffectiveVersionId) {
      file.status = FileStatus.IN_REVIEW;
      fileChanged = true;
    }
    if (fileChanged) {
      await this.fileRepo.save(file);
    }

    // 同步将合并审批的四阶表单草稿推进至 IN_REVIEW
    for (const b of bundledTargets) {
      b.version.status = FileStatus.IN_REVIEW;
      b.version.reviewerIds = version.reviewerIds || [];
      await this.versionRepo.save(b.version);
      if (!b.file.currentEffectiveVersionId) {
        b.file.status = FileStatus.IN_REVIEW;
        b.file.reviewerIds = file.reviewerIds || [];
        await this.fileRepo.save(b.file);
      }
    }

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.SUBMITTED_FOR_REVIEW,
      targetType: 'FILE_VERSION',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      beforeSummary: { status: beforeStatus },
      afterSummary: {
        status: FileStatus.IN_REVIEW,
        approvalNo: approval.approvalNo,
        externalApprovalNo: approval.externalApprovalNo,
        externalSystem: approval.externalSystem,
        pushStatus: approval.pushStatus,
        bundledForms: bundledTargets.map((b) => b.file.docNumber),
      },
    });

    return {
      file,
      version,
      approval,
      formatReport,
      bundledFormsCount: bundledTargets.length,
    };
  }

  /**
   * 状态机流转：已批准 (APPROVED) → 已生效 (EFFECTIVE)
   * 数据库事务 + PostgreSQL 悲观锁，原子保证一人一版与下游 QP 联动标警
   */
  async makeEffective(
    fileId: string,
    versionId: string,
    dto: { effectiveDate?: string; reviewDate?: string; releaseBundledForms?: boolean },
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({ where: { id: versionId, fileId } });
    if (!version) throw new NotFoundException('版本不存在');

    if (!ALLOWED_VERSION_TRANSITIONS[version.status]?.includes(FileStatus.EFFECTIVE)) {
      throw new BadRequestException(
        `状态机红线：仅“已批准”状态版本可执行生效发布（当前状态：${FILE_STATUS_LABELS[version.status]}）`,
      );
    }

    // 关键文件“培训合格才生效”门禁校验
    if (file.requireTrainingBeforeEffective) {
      const stats = await this.trainingsService.getVersionComplianceStats(file.id, version.id);
      if (!stats.allPassed) {
        throw new BadRequestException(
          `合规门禁拦截：该文件已启用“培训合格才生效”，当前培训通过率 ${stats.passRate}%（${stats.passed}/${stats.total}），须全员通过后方可生效！`,
        );
      }
    }

    const nowIso = new Date().toISOString();
    const effectiveDate = dto.effectiveDate || nowIso.slice(0, 10);
    const nextReviewDate =
      dto.reviewDate ||
      file.reviewDate ||
      new Date(Date.now() + 365 * 86400 * 1000).toISOString().slice(0, 10);

    const isPostgres = this.dataSource.options.type === 'postgres';
    const txRes = await this.dataSource.transaction(async (manager) => {
      const txFileRepo = manager.getRepository(QmsFile);
      const txVerRepo = manager.getRepository(FileVersion);

      const lockedFile = await txFileRepo.findOne({
        where: { id: fileId },
        ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
      });
      if (!lockedFile) throw new NotFoundException('文件不存在');

      const lockedVer = await txVerRepo.findOne({
        where: { id: versionId, fileId },
        ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
      });
      if (!lockedVer) throw new NotFoundException('版本不存在');

      if (!ALLOWED_VERSION_TRANSITIONS[lockedVer.status]?.includes(FileStatus.EFFECTIVE)) {
        throw new BadRequestException(
          `状态机红线：仅“已批准”状态版本可执行生效发布（当前状态：${FILE_STATUS_LABELS[lockedVer.status]}）`,
        );
      }

      // 1. 旧有效版本自动作废（保证任何时刻只有唯一有效版本）
      let oldObsoleted: FileVersion | null = null;
      if (lockedFile.currentEffectiveVersionId && lockedFile.currentEffectiveVersionId !== lockedVer.id) {
        const oldVer = await txVerRepo.findOne({
          where: { id: lockedFile.currentEffectiveVersionId },
          ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
        });
        if (oldVer && oldVer.status === FileStatus.EFFECTIVE) {
          oldVer.status = FileStatus.OBSOLETE;
          oldVer.obsoletedAt = nowIso;
          oldVer.obsoleteReason = `被新版本 ${lockedVer.versionNo} 自动替代作废`;
          oldVer.isLocked = true;
          oldObsoleted = await txVerRepo.save(oldVer);
        }
      }

      // 2. 新版生效并只读锁定
      lockedVer.status = FileStatus.EFFECTIVE;
      lockedVer.effectiveAt = nowIso;
      lockedVer.isLocked = true;
      const savedVer = await txVerRepo.save(lockedVer);

      // 3. 更新主台账唯一有效指针
      lockedFile.status = FileStatus.EFFECTIVE;
      lockedFile.currentVersion = savedVer.versionNo;
      lockedFile.currentEffectiveVersionId = savedVer.id;
      lockedFile.workingVersionId = null;
      lockedFile.effectiveDate = effectiveDate;
      lockedFile.reviewDate = nextReviewDate;
      lockedFile.cascadeAlert = null;
      lockedFile.cascadeTaskNo = null;
      lockedFile.searchText = `${lockedFile.docNumber} ${lockedFile.title} ${savedVer.textContent || ''}`;
      const savedFile = await txFileRepo.save(lockedFile);

      // 3.1 父子血缘联动：若本文件为二阶程序文件(QP)升版生效，自动标记直接下级文件待联动复核
      if (savedFile.category === FileCategory.QP && oldObsoleted) {
        const children = await txFileRepo.find({ where: { parentFileId: savedFile.id } });
        for (const child of children) {
          if (child.status === FileStatus.EFFECTIVE) {
            child.cascadeAlert = `父程序 ${savedFile.docNumber} 已由 ${oldObsoleted.versionNo} 升至 ${savedVer.versionNo}，请复核本文件引用条款是否需要联动修订。`;
            child.cascadeTaskNo = null;
            await txFileRepo.save(child);
          }
        }
      }

      return { savedFile, savedVer, oldObsoleted };
    });

    const obsoletedOldVersion = txRes.oldObsoleted;
    const savedFile = txRes.savedFile;
    const savedVersion = txRes.savedVer;

    if (obsoletedOldVersion) {
      await this.auditService.append({
        operatorId: user.id,
        operatorName: user.displayName,
        operatorRoles: user.roles,
        action: AuditAction.VERSION_OBSOLETED,
        targetType: 'FILE_VERSION',
        targetId: savedFile.id,
        docNumber: savedFile.docNumber,
        versionNo: obsoletedOldVersion.versionNo,
        beforeSummary: { status: FileStatus.EFFECTIVE },
        afterSummary: {
          status: FileStatus.OBSOLETE,
          replacedBy: savedVersion.versionNo,
          obsoletedAt: nowIso,
        },
      });
    }

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.VERSION_EFFECTIVE,
      targetType: 'FILE_VERSION',
      targetId: savedFile.id,
      docNumber: savedFile.docNumber,
      versionNo: savedVersion.versionNo,
      beforeSummary: { status: FileStatus.APPROVED },
      afterSummary: {
        status: FileStatus.EFFECTIVE,
        effectiveDate,
        reviewDate: nextReviewDate,
        autoObsoletedOldVersion: obsoletedOldVersion?.versionNo || null,
      },
    });

    // 4. 生效后按分发范围自动生成培训任务（幂等）
    const trainings = await this.trainingsService.generateForVersion(savedFile, savedVersion, user);

    // 4.1 同步推进 7 步审批流中的「发布」节点为完成、「文件宣贯」为进行中
    await this.approvalsService
      .markPublishStepCompleted(savedFile.id, savedVersion.id, user.displayName)
      .catch(() => {});

    // 4.2 若为一/二/三阶主文件发布，默认联动发布同一审批流中已批准的附带四阶表单 (FM)
    const releasedBundledForms: string[] = [];
    if (
      dto.releaseBundledForms !== false &&
      [FileCategory.QM, FileCategory.QP, FileCategory.WI].includes(savedFile.category)
    ) {
      const childFms = await this.fileRepo.find({
        where: { parentFileId: savedFile.id, category: FileCategory.FM },
      });
      for (const fm of childFms) {
        if (!fm.workingVersionId) continue;
        const fmVer = await this.versionRepo.findOne({
          where: { id: fm.workingVersionId, fileId: fm.id },
        });
        if (fmVer && fmVer.status === FileStatus.APPROVED) {
          await this.makeEffective(
            fm.id,
            fmVer.id,
            { effectiveDate, reviewDate: nextReviewDate, releaseBundledForms: false },
            user,
          );
          releasedBundledForms.push(fm.docNumber);
        }
      }
    }

    // 5. 生效后异步推送企业微信/文控群通知（不阻塞核心事务）
    const notifyEffective = await this.settingsService.getRawValue('notify_on_effective');
    if (notifyEffective !== 'false') {
      this.notificationsService
        .dispatchAlert({
          eventType: 'FILE_VERSION_EFFECTIVE',
          title: `受控文件正式生效发布：${savedFile.docNumber} ${savedVersion.versionNo}`,
          markdown:
            `> 文件名称：**${savedFile.title}**\n` +
            `> 归口部门：${savedFile.department} · 生效日期：${effectiveDate} · 下次复审：${nextReviewDate}\n` +
            `> 已自动派发培训签收任务：**${trainings.length}** 人次${obsoletedOldVersion ? ` · 旧版 ${obsoletedOldVersion.versionNo} 已自动作废` : ''}${releasedBundledForms.length ? `\n> 联动生效附带四阶表单：${releasedBundledForms.join('、')}` : ''}`,
          operator: user,
          writeAudit: true,
        })
        .catch(() => {});
    }

    return {
      file: savedFile,
      version: savedVersion,
      obsoletedOldVersion,
      generatedTrainingsCount: trainings.length,
      releasedBundledForms,
    };
  }

  /**
   * 发起复审/修订升版：已生效 → 创建新草稿版本（旧版保持已生效只读锁定）
   */
  async createRevisionDraft(
    fileId: string,
    dto: { changeReason?: string; wecomDocUrl?: string; textContent?: string },
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    if (file.status !== FileStatus.EFFECTIVE || !file.currentEffectiveVersionId) {
      throw new BadRequestException('仅“已生效”文件可发起复审/修订升版');
    }
    if (file.workingVersionId) {
      const activeWork = await this.versionRepo.findOne({
        where: { id: file.workingVersionId },
      });
      if (activeWork && activeWork.status !== FileStatus.EFFECTIVE && activeWork.status !== FileStatus.OBSOLETE) {
        throw new BadRequestException(
          `该文件已存在进行中的修订版本 ${activeWork.versionNo} (${FILE_STATUS_LABELS[activeWork.status]})，请先完成该版本流程`,
        );
      }
    }

    const effectiveVer = await this.versionRepo.findOne({
      where: { id: file.currentEffectiveVersionId },
    });
    const nextVersionNo = incrementVersion(effectiveVer?.versionNo || file.currentVersion);

    const newDraft = await this.versionRepo.save(
      this.versionRepo.create({
        fileId: file.id,
        versionNo: nextVersionNo,
        status: FileStatus.DRAFT,
        wecomDocUrl: dto.wecomDocUrl?.trim() || null,
        textContent:
          dto.textContent !== undefined
            ? dto.textContent
            : (effectiveVer?.textContent || '').replace(
                effectiveVer?.versionNo || '',
                nextVersionNo,
              ),
        richContent: effectiveVer?.richContent
          ? effectiveVer.richContent.replace(
              effectiveVer?.versionNo || '',
              nextVersionNo,
            )
          : null,
        changeSummary: dto.changeReason || `基于 ${effectiveVer?.versionNo} 发起复审修订升版`,
        templateId: file.templateId,
        formatCheckPassed: false,
        creatorId: user.id,
        creatorName: user.displayName,
        reviewerIds: file.reviewerIds || [],
        isLocked: false,
      }),
    );

    file.workingVersionId = newDraft.id;
    await this.fileRepo.save(file);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.VERSION_CREATED,
      targetType: 'FILE_VERSION',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: newDraft.versionNo,
      beforeSummary: { currentEffectiveVersion: effectiveVer?.versionNo },
      afterSummary: {
        newDraftVersion: newDraft.versionNo,
        changeReason: newDraft.changeSummary,
      },
    });

    return {
      file,
      previousEffectiveVersion: effectiveVer,
      newDraftVersion: newDraft,
    };
  }

  /**
   * 年度复审确认继续有效（免升版）：顺延复审日期并写入不可篡改审计追踪
   */
  async confirmAnnualReview(
    fileId: string,
    dto: { note?: string; nextReviewDate?: string },
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');
    if (file.status !== FileStatus.EFFECTIVE) {
      throw new BadRequestException('仅“已生效”文件可执行复审确认继续有效');
    }

    const cfg = await this.settingsService.getPublicConfig();
    const cycleDays = cfg.defaultReviewCycleDays || 365;
    const beforeReviewDate = file.reviewDate;
    const nextReviewDate =
      dto.nextReviewDate?.trim() ||
      new Date(Date.now() + cycleDays * 86400000).toISOString().slice(0, 10);

    file.reviewDate = nextReviewDate;
    const saved = await this.fileRepo.save(file);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FILE_REVIEW_CONFIRMED,
      targetType: 'FILE',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: file.currentVersion,
      beforeSummary: { reviewDate: beforeReviewDate },
      afterSummary: {
        reviewDate: nextReviewDate,
        conclusion: dto.note?.trim() || '经年度复审评估，现行受控版本持续适用，无需升版，顺延下一复审周期',
      },
    });

    return {
      file: saved,
      beforeReviewDate,
      nextReviewDate,
      ...computeReviewAlert(saved),
    };
  }

  /**
   * 一键企微催办逾期/即将到期复审文件（真实调用 NotificationsService）
   */
  async nudgeReviewWecom(fileId: string, operator: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');

    const ownerUser = file.ownerId
      ? await this.userRepo.findOne({ where: { id: file.ownerId } })
      : null;

    const alert = computeReviewAlert(file);
    const statusText =
      alert.reviewAlert === 'OVERDUE'
        ? `已逾期 ${Math.abs(alert.daysUntilReview || 0)} 天`
        : '即将到期';
    const messageText =
      `【QMS-DMS 复审催办提醒】受控文件 ${file.docNumber}《${file.title}》(${file.currentVersion})` +
      `复审日期为 ${file.reviewDate || '待定'}（状态：${statusText}），` +
      `请责任人 ${file.ownerName} 尽快登录文控系统完成“复审确认继续有效”或“发起修订升版”。`;

    const dispatch = await this.notificationsService.dispatchAlert({
      eventType: 'REVIEW_OVERDUE_NUDGE',
      title: `受控文件复审催办：${file.docNumber}`,
      markdown:
        `> 文件名称：**${file.title}** (${file.currentVersion})\n` +
        `> 责任人：${file.ownerName}（${file.department}）\n` +
        `> 复审日期：${file.reviewDate || '待定'}（**${statusText}**）\n` +
        `> 请尽快登录文控系统执行「复审确认继续有效」或「发起修订升版」。`,
      targetWecomUserIds: ownerUser?.wecomUserId ? [ownerUser.wecomUserId] : [],
      operator,
      writeAudit: false,
    });

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.WECOM_NUDGE_SENT,
      targetType: 'FILE',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: file.currentVersion,
      afterSummary: {
        channel: dispatch.deliveredChannels.join(',') || dispatch.mode,
        deliveredChannels: dispatch.deliveredChannels,
        errors: dispatch.errors,
        recipient: file.ownerName,
        department: file.department,
        messagePreview: messageText,
      },
    });

    const delivered = dispatch.deliveredChannels.length > 0;
    return {
      sent: delivered,
      mode: delivered
        ? 'LIVE_WECOM_PUSH'
        : dispatch.mode === 'DRY_RUN_NO_CHANNEL'
          ? 'NO_WECOM_CHANNEL_CONFIGURED'
          : 'DELIVERY_FAILED',
      deliveredChannels: dispatch.deliveredChannels,
      errors: dispatch.errors,
      recipient: file.ownerName,
      messageText,
      sentAt: dispatch.dispatchedAt,
    };
  }

  /**
   * 整份文件作废：已生效 → 已作废（事务原子保护）
   */
  async obsoleteFile(fileId: string, reason: string, user: AuthUser) {
    const nowIso = new Date().toISOString();
    const isPostgres = this.dataSource.options.type === 'postgres';
    const file = await this.dataSource.transaction(async (manager) => {
      const txFileRepo = manager.getRepository(QmsFile);
      const txVerRepo = manager.getRepository(FileVersion);

      const lockedFile = await txFileRepo.findOne({
        where: { id: fileId },
        ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
      });
      if (!lockedFile) throw new NotFoundException('文件不存在');
      if (lockedFile.status !== FileStatus.EFFECTIVE) {
        throw new BadRequestException('仅“已生效”文件可执行作废操作');
      }

      if (lockedFile.currentEffectiveVersionId) {
        const ver = await txVerRepo.findOne({
          where: { id: lockedFile.currentEffectiveVersionId },
          ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
        });
        if (ver) {
          ver.status = FileStatus.OBSOLETE;
          ver.obsoletedAt = nowIso;
          ver.obsoleteReason = reason || '工艺/体系调整，整份文件作废停用';
          ver.isLocked = true;
          await txVerRepo.save(ver);
        }
      }

      lockedFile.status = FileStatus.OBSOLETE;
      lockedFile.currentEffectiveVersionId = null;
      lockedFile.workingVersionId = null;
      return txFileRepo.save(lockedFile);
    });

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FILE_OBSOLETED,
      targetType: 'FILE',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: file.currentVersion,
      beforeSummary: { status: FileStatus.EFFECTIVE },
      afterSummary: { status: FileStatus.OBSOLETE, reason: reason || '整份文件作废停用', obsoletedAt: nowIso },
    });

    return file;
  }

  /**
   * 删除草稿（合规红线：仅允许删除未生效草稿文件或修订中的草稿版本）
   */
  async deleteDraft(fileId: string, versionId: string | undefined, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');

    const isPrivileged = user.roles.some((r) =>
      [RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER].includes(r),
    );

    const allVersions = await this.versionRepo.find({ where: { fileId: file.id } });

    if (file.currentEffectiveVersionId) {
      const targetVer = versionId
        ? allVersions.find((v) => v.id === versionId)
        : allVersions.find((v) => v.id === file.workingVersionId);

      if (!targetVer || targetVer.status !== FileStatus.DRAFT || targetVer.isLocked) {
        throw new BadRequestException(
          '合规红线拦截：已生效文件严禁物理删除！仅可撤销删除尚未提交审批的修订草稿版本（如需停用已生效文件请走“整份作废”流程）。',
        );
      }
      if (!isPrivileged && targetVer.creatorId !== user.id) {
        throw new ForbiddenException('仅草稿起草人、文控员、质量经理或系统管理员可删除该修订草稿');
      }

      await this.versionRepo.delete({ id: targetVer.id });
      if (file.workingVersionId === targetVer.id) {
        file.workingVersionId = null;
        await this.fileRepo.save(file);
      }

      await this.auditService.append({
        operatorId: user.id,
        operatorName: user.displayName,
        operatorRoles: user.roles,
        action: AuditAction.DRAFT_DELETED,
        targetType: 'FILE_VERSION',
        targetId: file.id,
        docNumber: file.docNumber,
        versionNo: targetVer.versionNo,
        beforeSummary: { versionStatus: FileStatus.DRAFT, title: file.title },
        afterSummary: { deleted: true, scope: 'REVISION_DRAFT_ONLY', retainedEffective: file.currentVersion },
      });

      return { deletedWholeFile: false, deletedVersionNo: targetVer.versionNo, docNumber: file.docNumber };
    }

    if (file.status !== FileStatus.DRAFT) {
      throw new BadRequestException(
        `合规红线拦截：当前文件状态为 [${FILE_STATUS_LABELS[file.status]}]，仅“草稿”状态允许删除！`,
      );
    }
    const hasNonDraft = allVersions.some((v) => v.status !== FileStatus.DRAFT || v.isLocked);
    if (hasNonDraft) {
      throw new BadRequestException('合规红线拦截：该文件存在非草稿历史版本，禁止物理删除');
    }
    if (!isPrivileged && file.ownerId !== user.id) {
      throw new ForbiddenException('仅起草人、文控员、质量经理或系统管理员可删除此草稿文件');
    }

    const docNumber = file.docNumber;
    const title = file.title;
    await this.versionRepo.delete({ fileId: file.id });
    await this.fileRepo.delete({ id: file.id });

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.DRAFT_DELETED,
      targetType: 'FILE',
      targetId: fileId,
      docNumber,
      versionNo: file.currentVersion,
      beforeSummary: { status: FileStatus.DRAFT, title, department: file.department },
      afterSummary: { deleted: true, scope: 'WHOLE_DRAFT_FILE' },
    });

    return { deletedWholeFile: true, docNumber, title };
  }
}
