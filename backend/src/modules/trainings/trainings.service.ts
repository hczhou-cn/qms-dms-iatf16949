import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as XLSX from 'xlsx';
import { QmsFile, FileVersion, Training, User, TrainingQuizQuestion } from '../../entities';
import { AuditAction, RoleCode, TRAINING_STATUS_LABELS, TrainingStatus } from '../../common/enums';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser } from '../../common/decorators';

@Injectable()
export class TrainingsService {
  constructor(
    @InjectRepository(Training)
    private readonly trainingRepo: Repository<Training>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /**
   * 按文件分发范围自动生成培训任务（去重幂等）
   */
  async generateForVersion(
    file: QmsFile,
    version: FileVersion,
    operator: AuthUser,
    customQuestions?: TrainingQuizQuestion[],
  ): Promise<Training[]> {
    const scope = file.distributionScope || ['ALL'];
    const extraUserIds = new Set(file.trainingExtraUserIds || []);
    const allUsers = await this.userRepo.find({ where: { active: true } });

    const targetUsers = allUsers.filter((u) => {
      // 外审员不参与企业内部培训
      if (u.roles.includes(RoleCode.AUDITOR) && u.roles.length === 1) return false;
      if (extraUserIds.has(u.id)) return true;
      if (scope.includes('ALL') || scope.includes('全员')) return true;
      return scope.includes(u.department);
    });

    const dueDate = new Date(Date.now() + 7 * 86400 * 1000)
      .toISOString()
      .slice(0, 10);

    const defaultQuestions: TrainingQuizQuestion[] = customQuestions?.length
      ? customQuestions
      : [
          {
            id: 'q1',
            question: `受控文件《${file.title}》(${file.docNumber}) 当前发布版本号是？`,
            options: ['V0.9', version.versionNo, 'V9.9', '草稿版'],
            correctIndex: 1,
          },
          {
            id: 'q2',
            question: '关于质量体系受控文件版本使用原则，以下哪项正确？',
            options: [
              '可自行保存旧版离线打印使用',
              '发现异常可直接手写涂改受控文件',
              '以文控系统台账当前唯一有效版本为准，旧版作废停用',
              '草稿可直接用于产线检验',
            ],
            correctIndex: 2,
          },
        ];

    // 万人规模高性能批量派发：单次查出已存在人员 + 每批 500 条批量 INSERT，避免 O(N) 串行 SQL 卡死
    const existingRows = await this.trainingRepo.find({
      where: { fileId: file.id, versionId: version.id },
      select: ['userId'],
    });
    const existingUserIds = new Set(existingRows.map((r) => r.userId));

    const toCreate: Partial<Training>[] = [];
    for (const target of targetUsers) {
      if (existingUserIds.has(target.id)) continue;
      toCreate.push({
        fileId: file.id,
        versionId: version.id,
        docNumber: file.docNumber,
        docTitle: file.title,
        versionNo: version.versionNo,
        userId: target.id,
        userName: target.displayName,
        department: target.department,
        status: TrainingStatus.NOT_STARTED,
        requireExam: Boolean(file.requireTrainingExam),
        passScore: 80,
        examQuestions: file.requireTrainingExam ? defaultQuestions : null,
        dueDate,
      });
    }

    const CHUNK_SIZE = 500;
    for (let i = 0; i < toCreate.length; i += CHUNK_SIZE) {
      const chunk = toCreate.slice(i, i + CHUNK_SIZE).map((item) => this.trainingRepo.create(item));
      await this.trainingRepo.save(chunk);
    }

    const allForVersion = await this.trainingRepo.find({
      where: { fileId: file.id, versionId: version.id },
    });

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.TRAINING_GENERATED,
      targetType: 'TRAINING',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      afterSummary: {
        newlyGeneratedCount: toCreate.length,
        totalAssignedCount: allForVersion.length,
        distributionScope: scope,
        requireExam: file.requireTrainingExam,
        dueDate,
      },
    });

    return allForVersion;
  }

  async list(
    user: AuthUser,
    filters: { fileId?: string; status?: TrainingStatus; mineOnly?: boolean; keyword?: string },
  ) {
    const qb = this.trainingRepo
      .createQueryBuilder('t')
      .orderBy('t.createdAt', 'DESC');

    const isManager = user.roles.some((r) =>
      [
        RoleCode.ADMIN,
        RoleCode.DOC_CONTROLLER,
        RoleCode.QUALITY_MANAGER,
        RoleCode.AUDITOR,
      ].includes(r),
    );

    if (filters.mineOnly || (!isManager && !user.roles.includes(RoleCode.DEPT_MANAGER))) {
      qb.andWhere('t.userId = :uid', { uid: user.id });
    } else if (!isManager && user.roles.includes(RoleCode.DEPT_MANAGER)) {
      qb.andWhere('(t.department = :dept OR t.userId = :uid)', {
        dept: user.department,
        uid: user.id,
      });
    }

    if (filters.fileId) {
      qb.andWhere('t.fileId = :fileId', { fileId: filters.fileId });
    }
    if (filters.status) {
      qb.andWhere('t.status = :status', { status: filters.status });
    }
    if (filters.keyword?.trim()) {
      const kw = `%${filters.keyword.trim()}%`;
      qb.andWhere(
        '(t.docNumber LIKE :kw OR t.docTitle LIKE :kw OR t.userName LIKE :kw OR t.department LIKE :kw)',
        { kw },
      );
    }

    return qb.getMany();
  }

  async listPaged(
    user: AuthUser,
    filters: {
      fileId?: string;
      status?: TrainingStatus;
      mineOnly?: boolean;
      keyword?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const page = Math.max(1, filters.page || 1);
    const pageSize = Math.min(200, Math.max(1, filters.pageSize || 20));
    const isAdminOrDccOrQm = user.roles.some((r) =>
      [RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER, RoleCode.AUDITOR].includes(r),
    );
    const isDeptMgr = user.roles.includes(RoleCode.DEPT_MANAGER);

    const buildBaseQb = (includeStatusFilter: boolean) => {
      const qb = this.trainingRepo.createQueryBuilder('t');
      if (filters.mineOnly || (!isAdminOrDccOrQm && !isDeptMgr)) {
        qb.andWhere('t.userId = :uid', { uid: user.id });
      } else if (!isAdminOrDccOrQm && isDeptMgr) {
        qb.andWhere('(t.department = :dept OR t.userId = :uid)', {
          dept: user.department,
          uid: user.id,
        });
      }
      if (filters.fileId) qb.andWhere('t.fileId = :fileId', { fileId: filters.fileId });
      if (includeStatusFilter && filters.status) {
        qb.andWhere('t.status = :status', { status: filters.status });
      }
      const kw = (filters.keyword || '').trim().toLowerCase();
      if (kw) {
        qb.andWhere(
          '(LOWER(t.docNumber) LIKE :kw OR LOWER(t.docTitle) LIKE :kw OR LOWER(t.userName) LIKE :kw OR LOWER(t.department) LIKE :kw)',
          { kw: `%${kw}%` },
        );
      }
      return qb;
    };

    // SQL 级真分页 + SQL 级 GROUP BY 状态聚合（十万条培训记录零内存膨胀）
    const [items, total] = await buildBaseQb(true)
      .orderBy('t.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    const aggRows = await buildBaseQb(false)
      .select('t.status', 'status')
      .addSelect('COUNT(*)', 'cnt')
      .groupBy('t.status')
      .getRawMany();

    const countMap: Record<string, number> = {};
    for (const r of aggRows) {
      countMap[String(r.status)] = parseInt(String(r.cnt || '0'), 10);
    }

    const summary = {
      total: Object.values(countMap).reduce((s, n) => s + n, 0),
      notStarted: countMap[TrainingStatus.NOT_STARTED] || 0,
      pendingExam: (countMap[TrainingStatus.PENDING_EXAM] || 0) + (countMap[TrainingStatus.READ] || 0),
      passed: countMap[TrainingStatus.PASSED] || 0,
    };

    return {
      items,
      total,
      page,
      pageSize,
      summary,
    };
  }

  async getVersionComplianceStats(fileId: string, versionId: string) {
    const tasks = await this.trainingRepo.find({ where: { fileId, versionId } });
    const total = tasks.length;
    const passed = tasks.filter((t) => t.status === TrainingStatus.PASSED).length;
    const readOrPassed = tasks.filter((t) =>
      [TrainingStatus.READ, TrainingStatus.PENDING_EXAM, TrainingStatus.PASSED].includes(
        t.status,
      ),
    ).length;
    const passRate = total === 0 ? 100 : Math.round((passed / total) * 100);
    return {
      total,
      passed,
      readOrPassed,
      pending: total - passed,
      passRate,
      allPassed: total > 0 && passed === total,
      tasks,
    };
  }

  /**
   * 员工阅读确认签收
   */
  async confirmRead(trainingId: string, note: string, user: AuthUser) {
    const task = await this.trainingRepo.findOne({ where: { id: trainingId } });
    if (!task) throw new NotFoundException('培训任务不存在');
    if (task.userId !== user.id) {
      throw new ForbiddenException('只能由本人确认阅读签收');
    }

    const beforeStatus = task.status;
    const nowIso = new Date().toISOString();
    task.readAt = task.readAt || nowIso;
    task.acknowledgeNote = note || '本人已仔细阅读并理解新版受控文件要求';

    if (task.requireExam) {
      task.status =
        task.status === TrainingStatus.PASSED
          ? TrainingStatus.PASSED
          : TrainingStatus.PENDING_EXAM;
    } else {
      task.status = TrainingStatus.PASSED;
      task.passedAt = nowIso;
    }

    const saved = await this.trainingRepo.save(task);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action:
        saved.status === TrainingStatus.PASSED
          ? AuditAction.TRAINING_PASSED
          : AuditAction.TRAINING_READ,
      targetType: 'TRAINING',
      targetId: saved.fileId,
      docNumber: saved.docNumber,
      versionNo: saved.versionNo,
      beforeSummary: { status: beforeStatus },
      afterSummary: {
        status: saved.status,
        readAt: saved.readAt,
        passedAt: saved.passedAt,
        note: saved.acknowledgeNote,
      },
    });

    return saved;
  }

  /**
   * 员工在线随堂测验 / 考核提交
   */
  async submitExam(trainingId: string, answers: number[], user: AuthUser) {
    const task = await this.trainingRepo.findOne({ where: { id: trainingId } });
    if (!task) throw new NotFoundException('培训任务不存在');
    if (task.userId !== user.id) {
      throw new ForbiddenException('只能由本人提交考核答题');
    }
    if (!task.examQuestions || task.examQuestions.length === 0) {
      throw new BadRequestException('当前培训任务无需考试，直接阅读确认即可通过');
    }

    const beforeStatus = task.status;
    const total = task.examQuestions.length;
    let correct = 0;
    task.examQuestions.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) correct++;
    });
    const score = Math.round((correct / total) * 100);
    const passed = score >= task.passScore;

    task.readAt = task.readAt || new Date().toISOString();
    task.examScore = score;
    task.status = passed ? TrainingStatus.PASSED : TrainingStatus.PENDING_EXAM;
    if (passed) {
      task.passedAt = new Date().toISOString();
    }

    const saved = await this.trainingRepo.save(task);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: passed ? AuditAction.TRAINING_PASSED : AuditAction.TRAINING_EXAM_SUBMITTED,
      targetType: 'TRAINING',
      targetId: saved.fileId,
      docNumber: saved.docNumber,
      versionNo: saved.versionNo,
      beforeSummary: { status: beforeStatus },
      afterSummary: { score, passScore: task.passScore, passed, status: saved.status },
    });

    return {
      ...saved,
      passed,
      correctCount: correct,
      totalQuestions: total,
    };
  }

  /**
   * 一键企微催办未完成培训人员（写入审计追踪）
   */
  async nudgePendingWecom(fileId: string | undefined, operator: AuthUser) {
    const qb = this.trainingRepo
      .createQueryBuilder('t')
      .where('t.status != :passed', { passed: TrainingStatus.PASSED });
    if (fileId) {
      qb.andWhere('t.fileId = :fileId', { fileId });
    }
    const pending = await qb.getMany();
    if (!pending.length) {
      return {
        sentCount: 0,
        recipients: [],
        messagePreview: '当前范围内所有受训人员均已通过培训闭环，无需催办！',
      };
    }

    const recipients = Array.from(
      new Set(pending.map((t) => `${t.userName}(${t.department})`)),
    );
    const pendingUserIds = Array.from(new Set(pending.map((t) => t.userId)));
    const matchedUsers = pendingUserIds.length
      ? await this.userRepo
          .createQueryBuilder('u')
          .select(['u.id', 'u.wecomUserId'])
          .where('u.id IN (:...ids)', { ids: pendingUserIds })
          .getMany()
      : [];
    const targetWecomUserIds = matchedUsers
      .map((u) => u.wecomUserId)
      .filter((id): id is string => Boolean(id && id.trim()));

    const sampleDoc = pending[0];
    const messagePreview = `【QMS-DMS 培训签收催办】您有受控文件《${sampleDoc.docTitle}》(${sampleDoc.docNumber} ${sampleDoc.versionNo}) 等共 ${pending.length} 条待完成阅读确认/考核任务，请在截止日期前登录企业微信文控应用完成闭环。`;

    // 真实调用 NotificationsService 发送企微群机器人 + 企微点对点应用消息
    const dispatch = await this.notificationsService.dispatchAlert({
      eventType: 'TRAINING_PENDING_NUDGE',
      title: `受控文件培训闭环催办（${pending.length} 条未完成）`,
      markdown:
        `> 涉及文件：**${sampleDoc.docNumber}《${sampleDoc.docTitle}》** (${sampleDoc.versionNo})${pending.length > 1 ? ` 等共 ${pending.length} 条待办` : ''}\n` +
        `> 待签收人数：**${recipients.length} 人**（${recipients.slice(0, 6).join('、')}${recipients.length > 6 ? ' 等' : ''}）\n` +
        `> 请相关人员尽快登录 QMS-DMS 完成受控文件阅读确认与随堂考核。`,
      targetWecomUserIds,
      operator,
      writeAudit: false,
    });

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.WECOM_NUDGE_SENT,
      targetType: 'TRAINING',
      targetId: fileId || 'ALL_PENDING_TRAININGS',
      docNumber: fileId ? sampleDoc.docNumber : undefined,
      afterSummary: {
        channel: dispatch.deliveredChannels.join(',') || dispatch.mode,
        deliveredChannels: dispatch.deliveredChannels,
        errors: dispatch.errors,
        pendingTaskCount: pending.length,
        recipients,
        messagePreview,
      },
    });

    const delivered = dispatch.deliveredChannels.length > 0;
    return {
      sent: delivered,
      sentCount: delivered ? recipients.length : 0,
      targetRecipientCount: recipients.length,
      pendingTaskCount: pending.length,
      mode: delivered
        ? 'LIVE_WECOM_PUSH'
        : dispatch.mode === 'DRY_RUN_NO_CHANNEL'
          ? 'NO_WECOM_CHANNEL_CONFIGURED'
          : 'DELIVERY_FAILED',
      deliveredChannels: dispatch.deliveredChannels,
      errors: dispatch.errors,
      recipients,
      messagePreview,
      sentAt: dispatch.dispatchedAt,
    };
  }

  /**
   * 导出受控文件培训签收与考核明细表 Excel (.xlsx)
   */
  async exportTrainingsExcel(
    user: AuthUser,
    query: { fileId?: string; status?: TrainingStatus; mineOnly?: boolean; keyword?: string },
  ): Promise<Buffer> {
    let rows = await this.list(user, {
      fileId: query.fileId,
      status: query.status,
      mineOnly: query.mineOnly,
    });
    const kw = (query.keyword || '').trim().toLowerCase();
    if (kw) {
      rows = rows.filter((r) =>
        `${r.docNumber} ${r.docTitle} ${r.userName} ${r.department}`.toLowerCase().includes(kw),
      );
    }
    const data = rows.map((r, idx) => ({
      序号: idx + 1,
      受控文件编号: r.docNumber,
      文件标题: r.docTitle,
      版本号: r.versionNo,
      受训人员: r.userName,
      所属部门: r.department,
      培训状态: TRAINING_STATUS_LABELS[r.status] || r.status,
      是否考核: r.requireExam ? `是（及格线${r.passScore}分）` : '仅阅读确认',
      考核分数: r.examScore ?? '-',
      截止日期: r.dueDate || '-',
      阅读确认时间: r.readAt ? r.readAt.slice(0, 19).replace('T', ' ') : '-',
      通过闭环时间: r.passedAt ? r.passedAt.slice(0, 19).replace('T', ' ') : '-',
    }));
    const ws = XLSX.utils.json_to_sheet(
      data.length ? data : [{ 提示: '当前筛选条件下暂无培训闭环记录' }],
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '培训签收与考核闭环记录');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }
}
