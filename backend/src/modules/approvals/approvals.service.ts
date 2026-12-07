import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import { DataSource, Repository } from 'typeorm';
import {
  Approval,
  ApprovalStepKey,
  ApprovalWorkflowAssignee,
  ApprovalWorkflowNode,
  BundledApprovalItem,
  FileVersion,
  QmsFile,
  User,
} from '../../entities';
import {
  ALLOWED_VERSION_TRANSITIONS,
  ApprovalStatus,
  AuditAction,
  FileStatus,
  RoleCode,
} from '../../common/enums';
import {
  generateApprovalSignatureHash,
  verifyHmacSignature,
} from '../../common/utils/crypto.util';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { TrainingsService } from '../trainings/trainings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthUser } from '../../common/decorators';

export const STANDARD_WORKFLOW_STEPS: {
  stepKey: ApprovalStepKey;
  stepName: string;
  roleHint: string;
}[] = [
  { stepKey: 'START', stepName: '开始', roleHint: '发起人' },
  { stepKey: 'DCC_REVIEW', stepName: '文控审核', roleHint: '审批人' },
  { stepKey: 'COUNTERSIGN', stepName: '会签', roleHint: '审批人' },
  { stepKey: 'APPROVE', stepName: '批准', roleHint: '审批人' },
  { stepKey: 'PUBLISH', stepName: '发布', roleHint: '审批人' },
  { stepKey: 'TRAIN_DELIVER', stepName: '文件宣贯', roleHint: '审批人' },
  { stepKey: 'TRAIN_CONFIRM', stepName: '宣贯确认', roleHint: '审批人' },
];

@Injectable()
export class ApprovalsService {
  private readonly logger = new Logger(ApprovalsService.name);

  constructor(
    @InjectRepository(Approval)
    private readonly approvalRepo: Repository<Approval>,
    @InjectRepository(QmsFile)
    private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion)
    private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly settingsService: SettingsService,
    private readonly auditService: AuditService,
    private readonly trainingsService: TrainingsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async list(filters?: {
    status?: ApprovalStatus;
    fileId?: string;
    mode?: 'INTERNAL_QMS' | 'EXTERNAL_OA';
  }) {
    const where: any = {};
    if (filters?.status) where.status = filters.status;
    if (filters?.fileId) where.fileId = filters.fileId;
    const rows = await this.approvalRepo.find({ where, order: { createdAt: 'DESC' } });
    if (filters?.mode === 'INTERNAL_QMS') {
      return rows.filter((r) => r.externalSystem === 'QMS_INTERNAL');
    }
    if (filters?.mode === 'EXTERNAL_OA') {
      return rows.filter((r) => r.externalSystem !== 'QMS_INTERNAL');
    }
    return rows;
  }

  private toAssignee(u: User): ApprovalWorkflowAssignee {
    return {
      userId: u.id,
      displayName: u.displayName,
      department: u.department,
      jobTitle: u.jobTitle || '',
      wecomUserId: u.wecomUserId || '',
    };
  }

  /**
   * 构建标准 7 步企业审批流节点：
   * - 全部 7 步均支持多选人员，且提交配置时全部 7 步均为必填（每步至少 1 人）；
   * - 合规红线：第 4 步「批准」严禁包含起草人本人 (SoD)；
   * - 第 7 步「宣贯确认」为整条审批流的终审节点。
   */
  private async buildWorkflowNodes(
    workflowSteps: Record<string, string[]> | undefined,
    drafterId: string,
    drafterName: string,
    nowIso: string,
    workflowMode: 'INTERNAL_QMS' | 'EXTERNAL_OA' = 'EXTERNAL_OA',
  ): Promise<ApprovalWorkflowNode[]> {
    const activeUsers = await this.userRepo.find({ where: { active: true } });
    const userMap = new Map(activeUsers.map((u) => [u.id, u]));

    const drafter = userMap.get(drafterId);
    const defaultDcc = activeUsers.find((u) => u.roles.includes(RoleCode.DOC_CONTROLLER));
    const defaultQm = activeUsers.find(
      (u) => u.roles.includes(RoleCode.QUALITY_MANAGER) && u.id !== drafterId,
    );
    const defaultApprover =
      defaultQm || activeUsers.find((u) => u.id !== drafterId && u.roles.includes(RoleCode.ADMIN));
    const defaultCountersign =
      activeUsers.find((u) => u.roles.includes(RoleCode.DEPT_MANAGER) && u.id !== drafterId) ||
      defaultDcc ||
      defaultApprover;

    const strictMode = Boolean(workflowSteps && Object.keys(workflowSteps).length > 0);

    const resolveList = (
      stepKey: ApprovalStepKey,
      stepLabel: string,
      fallbackUsers: (User | undefined)[],
    ): ApprovalWorkflowAssignee[] => {
      if (strictMode) {
        const ids = workflowSteps?.[stepKey];
        const picked = Array.isArray(ids)
          ? Array.from(new Set(ids))
              .map((id) => userMap.get(id))
              .filter((u): u is User => Boolean(u))
              .map((u) => this.toAssignee(u))
          : [];
        if (picked.length === 0) {
          throw new BadRequestException(
            `审批流配置不完整：步骤「${stepLabel}」为必填项，请至少选择 1 名人员！`,
          );
        }
        return picked;
      }

      const fallback = fallbackUsers
        .filter((u): u is User => Boolean(u))
        .map((u) => this.toAssignee(u));
      if (fallback.length === 0 && drafter) {
        return [this.toAssignee(drafter)];
      }
      return fallback;
    };

    const startAssignees = resolveList('START', '1. 开始（发起人）', [drafter]);
    const dccAssignees = resolveList('DCC_REVIEW', '2. 文控审核', [defaultDcc || defaultApprover]);
    const countersignAssignees = resolveList('COUNTERSIGN', '3. 会签', [defaultCountersign]);
    const approveAssignees = resolveList('APPROVE', '4. 批准', [defaultApprover]);
    const publishAssignees = resolveList('PUBLISH', '5. 发布', [defaultDcc, drafter]);
    const deliverAssignees = resolveList('TRAIN_DELIVER', '6. 文件宣贯', [drafter]);
    const confirmAssignees = resolveList('TRAIN_CONFIRM', '7. 宣贯确认（终审）', [defaultDcc || defaultApprover]);

    // 合规红线前置校验：批准节点严禁配置起草人本人（SoD）
    if (approveAssignees.some((a) => a.userId === drafterId)) {
      throw new ForbiddenException(
        `合规红线拦截（职责分离 SoD）：「批准」步骤的审批人不能包含文件起草人 [${drafterName}]，请重新指定批准人！`,
      );
    }

    return [
      {
        stepKey: 'START',
        stepName: '开始',
        roleHint: '发起人',
        assignees: startAssignees,
        status: 'DONE',
        completedAt: nowIso,
        completedByName: drafterName,
        comment:
          workflowMode === 'INTERNAL_QMS'
            ? '发起受控文件 QMS-DMS 站内 7 步审批流'
            : '发起受控文件审批并推送至企业内部审批系统',
      },
      {
        stepKey: 'DCC_REVIEW',
        stepName: '文控审核',
        roleHint: '审批人',
        assignees: dccAssignees,
        status: 'IN_PROGRESS',
        completedAt: null,
        completedByName: null,
        comment: null,
      },
      {
        stepKey: 'COUNTERSIGN',
        stepName: '会签',
        roleHint: '审批人',
        assignees: countersignAssignees,
        status: 'PENDING',
        completedAt: null,
        completedByName: null,
        comment: null,
      },
      {
        stepKey: 'APPROVE',
        stepName: '批准',
        roleHint: '审批人',
        assignees: approveAssignees,
        status: 'PENDING',
        completedAt: null,
        completedByName: null,
        comment: null,
      },
      {
        stepKey: 'PUBLISH',
        stepName: '发布',
        roleHint: '审批人',
        assignees: publishAssignees,
        status: 'PENDING',
        completedAt: null,
        completedByName: null,
        comment: null,
      },
      {
        stepKey: 'TRAIN_DELIVER',
        stepName: '文件宣贯',
        roleHint: '审批人',
        assignees: deliverAssignees,
        status: 'PENDING',
        completedAt: null,
        completedByName: null,
        comment: null,
      },
      {
        stepKey: 'TRAIN_CONFIRM',
        stepName: '宣贯确认',
        roleHint: '终审确认人',
        assignees: confirmAssignees,
        status: 'PENDING',
        completedAt: null,
        completedByName: null,
        comment: null,
      },
    ];
  }

  /**
   * 创建 7 步审批流单据（支持双模式：EXTERNAL_OA 推送企业外部审批系统 | INTERNAL_QMS 启动 QMS-DMS 系统内置审批流）
   */
  async createExternalLink(params: {
    file: QmsFile;
    version: FileVersion;
    externalApprovalNo: string;
    externalSystem: string;
    workflowMode?: 'INTERNAL_QMS' | 'EXTERNAL_OA';
    submitter: AuthUser;
    workflowSteps?: Record<string, string[]>;
    bundledItems?: BundledApprovalItem[];
  }): Promise<Approval> {
    const nowIso = new Date().toISOString();
    const seq = `${nowIso.slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const approvalNo = `APR-${seq}`;
    const isInternal =
      params.workflowMode === 'INTERNAL_QMS' || params.externalSystem === 'QMS_INTERNAL';

    const workflowNodes = await this.buildWorkflowNodes(
      params.workflowSteps,
      params.version.creatorId,
      params.version.creatorName,
      nowIso,
      isInternal ? 'INTERNAL_QMS' : 'EXTERNAL_OA',
    );

    const bundledItems = params.bundledItems || [];

    // 1. QMS-DMS 系统内置审批流模式：直接启动站内 7 步流转，无需推送外部 OA
    if (isInternal) {
      const record = this.approvalRepo.create({
        approvalNo,
        fileId: params.file.id,
        versionId: params.version.id,
        versionNo: params.version.versionNo,
        docNumber: params.file.docNumber,
        docTitle: params.file.title,
        externalApprovalNo: params.externalApprovalNo,
        externalSystem: 'QMS_INTERNAL',
        drafterId: params.version.creatorId,
        drafterName: params.version.creatorName,
        status: ApprovalStatus.PENDING,
        workflowNodes,
        currentStepKey: 'DCC_REVIEW',
        bundledItems,
        pushStatus: 'INTERNAL_NATIVE',
        pushReceipt: {
          mode: 'INTERNAL_NATIVE',
          note: '已启用 QMS-DMS 系统内置 7 步审批流，各节点审批人可直接在站内在线签批，审批进度与结果实时同步至「审批状态查询」台账。',
          startedAt: nowIso,
        },
      });
      const saved = await this.approvalRepo.save(record);
      const firstActive = (saved.workflowNodes || []).find((n) => n.status === 'IN_PROGRESS');
      if (firstActive) {
        this.notifyStepAssignees(saved, firstActive, params.submitter, 'NEW_TASK').catch((err) =>
          this.logger.warn(`Notify internal step failed: ${err?.message}`),
        );
      }
      return saved;
    }

    // 2. 企业 OA / 企微外部打通模式：按标准契约推送并等待外部回调或桥接同步
    const pushUrl = (await this.settingsService.getRawValue('external_approval_push_url')).trim();

    const outboundPayload = {
      approvalNo,
      externalApprovalNo: params.externalApprovalNo,
      externalSystem: params.externalSystem || 'EXTERNAL_OA_WEBHOOK',
      docNumber: params.file.docNumber,
      docTitle: params.file.title,
      versionNo: params.version.versionNo,
      department: params.file.department,
      drafter: {
        userId: params.version.creatorId,
        displayName: params.version.creatorName,
      },
      bundledForms: bundledItems,
      workflowSteps: workflowNodes.map((n) => ({
        stepKey: n.stepKey,
        stepName: n.stepName,
        assignees: n.assignees,
      })),
      callbackEndpoints: {
        stepSync: '/api/approvals/webhook/sync-step',
        finalDecision: '/api/approvals/webhook/callback',
      },
      pushedAt: nowIso,
    };

    let pushStatus = 'LOCAL_BRIDGE_READY';
    let pushReceipt: Record<string, any> = {
      mode: 'LOCAL_BRIDGE_READY',
      note: '未配置企业审批推送 Webhook URL（可在系统运维→基本参数中填入 external_approval_push_url 启用真实推送）；已按标准契约生成推送载荷并支持外部状态机回调同步。',
      payloadPreview: outboundPayload,
    };

    if (pushUrl && /^https?:\/\//i.test(pushUrl)) {
      try {
        const bodyStr = JSON.stringify(outboundPayload);
        const secret =
          this.config.get<string>('APPROVAL_WEBHOOK_SECRET') || 'qms-webhook-secret-2026';
        const sig = crypto.createHmac('sha256', secret).update(bodyStr).digest('hex');
        const resp = await fetch(pushUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-QMS-Signature': sig,
          },
          body: bodyStr,
          signal: AbortSignal.timeout(10000),
        });
        const respText = await resp.text().catch(() => '');
        if (resp.ok) {
          pushStatus = 'PUSHED_LIVE';
          pushReceipt = {
            mode: 'PUSHED_LIVE',
            targetUrl: pushUrl,
            httpStatus: resp.status,
            responseSnippet: respText.slice(0, 300),
            pushedAt: nowIso,
          };
        } else {
          pushStatus = 'PUSH_FAILED';
          pushReceipt = {
            mode: 'PUSH_FAILED',
            targetUrl: pushUrl,
            httpStatus: resp.status,
            error: respText.slice(0, 300) || `HTTP ${resp.status}`,
            pushedAt: nowIso,
          };
        }
      } catch (err: any) {
        this.logger.warn(`Push to external approval URL failed: ${err?.message}`);
        pushStatus = 'PUSH_FAILED';
        pushReceipt = {
          mode: 'PUSH_FAILED',
          targetUrl: pushUrl,
          error: err?.message || '网络请求超时',
          pushedAt: nowIso,
        };
      }
    }

    const record = this.approvalRepo.create({
      approvalNo,
      fileId: params.file.id,
      versionId: params.version.id,
      versionNo: params.version.versionNo,
      docNumber: params.file.docNumber,
      docTitle: params.file.title,
      externalApprovalNo: params.externalApprovalNo,
      externalSystem: params.externalSystem || 'EXTERNAL_OA_WEBHOOK',
      drafterId: params.version.creatorId,
      drafterName: params.version.creatorName,
      status: ApprovalStatus.PENDING,
      workflowNodes,
      currentStepKey: 'DCC_REVIEW',
      bundledItems,
      pushStatus,
      pushReceipt,
    });
    return this.approvalRepo.save(record);
  }

  /**
   * QMS-DMS 系统内置 7 步审批流在线签批处理：
   * - 仅允许当前步骤指定审批人或系统管理员操作（外审员 AUDITOR 只读禁止）；
   * - 「会签」节点支持多人依次会签，全部人员会签通过后自动推进至「批准」；任一人员驳回即整体退回草稿；
   * - 「批准」节点强制校验 SoD（职责分离：批准人 ≠ 起草人，管理员亦不可绕过）；
   * - 第 7 步「宣贯确认」通过后自动签发电子签名哈希并置为已批准，实时同步至「审批状态查询」台账。
   */
  async handleInternalAction(params: {
    approvalId: string;
    decision: 'APPROVED' | 'REJECTED';
    stepKey?: ApprovalStepKey;
    comment?: string;
    operator: AuthUser;
  }) {
    const isAuditorOnly =
      params.operator.roles.includes(RoleCode.AUDITOR) && params.operator.roles.length === 1;
    if (isAuditorOnly) {
      throw new ForbiddenException('外审员为只读权限，禁止执行审批操作');
    }

    const approval = await this.approvalRepo.findOne({ where: { id: params.approvalId } });
    if (!approval) throw new NotFoundException('未找到匹配的站内审批单');
    if (approval.externalSystem !== 'QMS_INTERNAL') {
      throw new BadRequestException(
        '该审批单属于企业 OA 外部审批模式，请通过外部回调或节点同步接口处理',
      );
    }
    if (approval.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`审批单 ${approval.approvalNo} 已完结，无法重复签批`);
    }

    const nodes: ApprovalWorkflowNode[] =
      Array.isArray(approval.workflowNodes) && approval.workflowNodes.length > 0
        ? approval.workflowNodes.map((n) => ({
            ...n,
            signRecords: Array.isArray(n.signRecords) ? [...n.signRecords] : [],
          }))
        : [];
    if (!nodes.length) {
      throw new BadRequestException('该审批单缺少 7 步流程节点配置');
    }

    const activeIdx = nodes.findIndex((n) => n.status === 'IN_PROGRESS');
    if (activeIdx < 0) {
      throw new BadRequestException('当前无进行中的审批步骤');
    }
    const activeNode = nodes[activeIdx];
    if (params.stepKey && params.stepKey !== activeNode.stepKey) {
      throw new BadRequestException(
        `当前待审批节点为「${activeNode.stepName}」，与请求步骤不一致，请刷新页面后重试`,
      );
    }

    const isAdmin = params.operator.roles.includes(RoleCode.ADMIN);
    const isAssignee = (activeNode.assignees || []).some((a) => a.userId === params.operator.id);
    if (!isAssignee && !isAdmin) {
      const names = (activeNode.assignees || []).map((a) => a.displayName).join('、') || '指定人员';
      throw new ForbiddenException(
        `当前步骤「${activeNode.stepName}」仅允许指定审批人（${names}）或系统管理员处理`,
      );
    }

    // 1. 驳回：任意步骤驳回立即终止审批单并回退主文件与附带四阶表单至草稿
    if (params.decision === 'REJECTED') {
      const rejectComment =
        params.comment?.trim() || `站内审批步骤「${activeNode.stepName}」驳回，退回草稿修改`;
      return this.processDecision({
        approvalId: approval.id,
        decision: 'REJECTED',
        approverId: params.operator.id,
        approverName: params.operator.displayName,
        comment: rejectComment,
        source: 'INTERNAL_WORKFLOW',
        operator: params.operator,
        rejectedStepKey: activeNode.stepKey,
      });
    }

    // 2. 第 4 步「批准」硬红线校验：批准人绝对禁止为起草人（SoD，连 ADMIN 也不可绕过）
    if (activeNode.stepKey === 'APPROVE' && params.operator.id === approval.drafterId) {
      await this.auditService.append({
        operatorId: params.operator.id,
        operatorName: params.operator.displayName,
        operatorRoles: params.operator.roles,
        action: AuditAction.APPROVAL_SOD_BLOCKED,
        targetType: 'APPROVAL',
        targetId: approval.fileId,
        docNumber: approval.docNumber,
        versionNo: approval.versionNo,
        afterSummary: {
          reason: '站内审批第 4 步「批准」处理人与起草人相同，触发职责分离(SoD)红线拦截',
          drafterId: approval.drafterId,
          attemptedApproverId: params.operator.id,
          approvalNo: approval.approvalNo,
        },
      });
      throw new ForbiddenException(
        `合规红线拦截（职责分离 SoD）：「批准」步骤处理人 [${params.operator.displayName}] 不能是文件起草人 [${approval.drafterName}]，请切换其他批准人账号签批！`,
      );
    }

    const nowIso = new Date().toISOString();
    const cleanComment = params.comment?.trim() || `同意（${activeNode.stepName}通过）`;
    const isAdminOverride = !isAssignee && isAdmin;

    const existingRecords = activeNode.signRecords || [];
    const alreadySigned = existingRecords.some(
      (r) => r.userId === params.operator.id && r.decision === 'APPROVED',
    );
    if (alreadySigned && activeNode.stepKey === 'COUNTERSIGN' && !isAdminOverride) {
      throw new BadRequestException('您已完成本节点会签，正在等待其他会签人员确认');
    }

    existingRecords.push({
      userId: params.operator.id,
      displayName: params.operator.displayName,
      department: params.operator.department,
      decision: 'APPROVED',
      comment: cleanComment,
      signedAt: nowIso,
      isAdminOverride,
    });
    activeNode.signRecords = existingRecords;

    // 3. 第 3 步「会签」多签逻辑：所有指定会签人依次确认后才流转至第 4 步（管理员代签可直接推进）
    if (
      activeNode.stepKey === 'COUNTERSIGN' &&
      !isAdminOverride &&
      (activeNode.assignees || []).length > 1
    ) {
      const signedIds = new Set(
        existingRecords.filter((r) => r.decision === 'APPROVED').map((r) => r.userId),
      );
      const pendingAssignees = activeNode.assignees.filter((a) => !signedIds.has(a.userId));
      if (pendingAssignees.length > 0) {
        activeNode.comment = `已会签 ${signedIds.size}/${activeNode.assignees.length} 人（待 ${pendingAssignees.map((p) => p.displayName).join('、')} 确认）`;
        approval.workflowNodes = nodes;
        const saved = await this.approvalRepo.save(approval);

        await this.auditService.append({
          operatorId: params.operator.id,
          operatorName: params.operator.displayName,
          operatorRoles: params.operator.roles,
          action: AuditAction.FILE_UPDATED,
          targetType: 'APPROVAL',
          targetId: approval.fileId,
          docNumber: approval.docNumber,
          versionNo: approval.versionNo,
          afterSummary: {
            action: 'INTERNAL_APPROVAL_COUNTERSIGNED',
            approvalNo: approval.approvalNo,
            stepName: activeNode.stepName,
            signedCount: signedIds.size,
            totalAssignees: activeNode.assignees.length,
            comment: cleanComment,
          },
        });

        return {
          approval: saved,
          completedStep: activeNode,
          stepCompleted: false,
          signedCount: signedIds.size,
          totalAssignees: activeNode.assignees.length,
          nextStepKey: activeNode.stepKey,
        };
      }
    }

    // 4. 第 7 步「宣贯确认」为整条 7 步审批流的终审节点：签发电子签名哈希并置为已批准
    if (activeNode.stepKey === 'TRAIN_CONFIRM') {
      // 先保存第 7 步的 signRecords
      approval.workflowNodes = nodes;
      await this.approvalRepo.save(approval);

      const approveNode = nodes.find((n) => n.stepKey === 'APPROVE');
      const configuredApprover = approveNode?.assignees?.[0];
      const finalApproverId =
        approval.approverId ||
        configuredApprover?.userId ||
        (params.operator.id !== approval.drafterId ? params.operator.id : undefined);
      const finalApproverName =
        approval.approverName ||
        configuredApprover?.displayName ||
        params.operator.displayName;

      return this.processDecision({
        approvalId: approval.id,
        decision: 'APPROVED',
        approverId: finalApproverId,
        approverName: finalApproverName,
        finalStepOperatorName: params.operator.displayName,
        comment: cleanComment || 'QMS-DMS 系统内置审批流第 7 步「宣贯确认」终审通过',
        source: 'INTERNAL_WORKFLOW',
        operator: params.operator,
      });
    }

    // 5. 第 4 步「批准」记录最终批准人（供终审签发电子签名存证）
    if (activeNode.stepKey === 'APPROVE') {
      approval.approverId = params.operator.id;
      approval.approverName = params.operator.displayName;
    }

    // 完成当前节点并推进至下一步
    activeNode.status = 'DONE';
    activeNode.completedAt = nowIso;
    activeNode.completedByName = isAdminOverride
      ? `${params.operator.displayName} (管理员代办)`
      : activeNode.stepKey === 'COUNTERSIGN' && existingRecords.length > 1
        ? existingRecords.map((r) => r.displayName).join('、')
        : params.operator.displayName;
    activeNode.comment = cleanComment;

    let nextStepKey: ApprovalStepKey | null = null;
    if (activeIdx + 1 < nodes.length) {
      if (nodes[activeIdx + 1].status === 'PENDING') {
        nodes[activeIdx + 1].status = 'IN_PROGRESS';
      }
      nextStepKey = nodes[activeIdx + 1].stepKey;
    }

    approval.workflowNodes = nodes;
    approval.currentStepKey = nextStepKey;
    const saved = await this.approvalRepo.save(approval);

    if (nextStepKey) {
      const nextNode = nodes.find((n) => n.stepKey === nextStepKey);
      if (nextNode) {
        this.notifyStepAssignees(saved, nextNode, params.operator, 'NEW_TASK').catch((err) =>
          this.logger.warn(`Notify next internal step failed: ${err?.message}`),
        );
      }
    }

    await this.auditService.append({
      operatorId: params.operator.id,
      operatorName: params.operator.displayName,
      operatorRoles: params.operator.roles,
      action: AuditAction.FILE_UPDATED,
      targetType: 'APPROVAL',
      targetId: approval.fileId,
      docNumber: approval.docNumber,
      versionNo: approval.versionNo,
      afterSummary: {
        action: 'INTERNAL_APPROVAL_STEP_APPROVED',
        approvalNo: approval.approvalNo,
        completedStep: activeNode.stepName,
        nextStepKey,
        comment: cleanComment,
        isAdminOverride,
      },
    });

    return {
      approval: saved,
      completedStep: activeNode,
      stepCompleted: true,
      nextStepKey,
    };
  }

  /**
   * 外部审批系统逐节点状态机同步（开始 → 文控审核 → 会签 → 批准 → 发布 → 文件宣贯 → 宣贯确认）
   */
  async syncWorkflowStep(params: {
    approvalId?: string;
    externalApprovalNo?: string;
    stepKey: ApprovalStepKey;
    status: 'DONE' | 'REJECTED';
    operatorId?: string;
    operatorWecomId?: string;
    operatorName?: string;
    comment?: string;
    source: 'WEBHOOK_STEP_SYNC' | 'MANUAL_STEP_SYNC';
    operator: AuthUser;
  }) {
    let approval: Approval | null = null;
    if (params.approvalId) {
      approval = await this.approvalRepo.findOne({ where: { id: params.approvalId } });
    } else if (params.externalApprovalNo) {
      approval = await this.approvalRepo.findOne({
        where: { externalApprovalNo: params.externalApprovalNo },
        order: { createdAt: 'DESC' },
      });
    }
    if (!approval) throw new NotFoundException('未找到匹配的审批流程单');

    // 驳回逻辑：若仍在终审前，整体驳回并回退主文件+合并四阶表单至草稿态
    if (params.status === 'REJECTED') {
      if (approval.status === ApprovalStatus.PENDING) {
        return this.processDecision({
          approvalId: approval.id,
          decision: 'REJECTED',
          approverId: params.operatorId || params.operator.id,
          approverWecomId: params.operatorWecomId,
          approverName: params.operatorName || params.operator.displayName,
          comment: params.comment || `节点「${params.stepKey}」审批驳回`,
          source: params.source === 'WEBHOOK_STEP_SYNC' ? 'WEBHOOK_CALLBACK' : 'MANUAL_REGISTER',
          operator: params.operator,
          rejectedStepKey: params.stepKey,
        });
      }
      throw new BadRequestException('该审批单已终结，无法执行驳回');
    }

    // 第 4 步「批准」节点完成：强制校验批准人 ≠ 起草人 (SoD) 并记录批准人，但流程继续推进至第 5 步「发布」（终审为第 7 步）
    if (params.stepKey === 'APPROVE') {
      const approveNode = (approval.workflowNodes || []).find((n) => n.stepKey === 'APPROVE');
      const configuredApprover = approveNode?.assignees?.[0];
      const stepApproverId = params.operatorId || configuredApprover?.userId || params.operator.id;
      const stepApproverName =
        params.operatorName || configuredApprover?.displayName || params.operator.displayName;
      if (stepApproverId === approval.drafterId) {
        throw new ForbiddenException(
          `合规红线拦截（职责分离 SoD）：「批准」步骤处理人 [${stepApproverName}] 不能是文件起草人 [${approval.drafterName}]`,
        );
      }
      approval.approverId = stepApproverId;
      approval.approverName = stepApproverName;
    }

    // 第 7 步「宣贯确认」为整条 7 步审批流的终审节点：完成后落锤签发电子签名哈希，主文件及附带四阶表单统一置为 APPROVED
    if (params.stepKey === 'TRAIN_CONFIRM') {
      if (approval.status === ApprovalStatus.PENDING) {
        const approveNode = (approval.workflowNodes || []).find((n) => n.stepKey === 'APPROVE');
        const configuredApprover = approveNode?.assignees?.[0];
        const finalApproverId =
          approval.approverId ||
          configuredApprover?.userId ||
          (params.operatorId && params.operatorId !== approval.drafterId ? params.operatorId : undefined) ||
          params.operator.id;
        const finalApproverName =
          approval.approverName ||
          configuredApprover?.displayName ||
          params.operatorName ||
          params.operator.displayName;
        const finalApproverWecomId =
          finalApproverId === configuredApprover?.userId
            ? configuredApprover?.wecomUserId
            : finalApproverId === params.operatorId
              ? params.operatorWecomId
              : undefined;
        return this.processDecision({
          approvalId: approval.id,
          decision: 'APPROVED',
          approverId: finalApproverId,
          approverWecomId: finalApproverWecomId,
          approverName: finalApproverName,
          finalStepOperatorName:
            params.operatorName ||
            approval.workflowNodes?.find((n) => n.stepKey === 'TRAIN_CONFIRM')?.assignees?.[0]
              ?.displayName ||
            params.operator.displayName,
          comment: params.comment || '企业审批系统第 7 步「宣贯确认」终审通过',
          source: params.source === 'WEBHOOK_STEP_SYNC' ? 'WEBHOOK_CALLBACK' : 'MANUAL_REGISTER',
          operator: params.operator,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const nodes: ApprovalWorkflowNode[] =
      Array.isArray(approval.workflowNodes) && approval.workflowNodes.length > 0
        ? approval.workflowNodes.map((n) => ({ ...n }))
        : STANDARD_WORKFLOW_STEPS.map((s) => ({
            stepKey: s.stepKey,
            stepName: s.stepName,
            roleHint: s.roleHint,
            assignees: [],
            status: s.stepKey === 'START' ? 'DONE' : 'PENDING',
          }));

    const targetIdx = nodes.findIndex((n) => n.stepKey === params.stepKey);
    if (targetIdx < 0) throw new BadRequestException(`未知审批步骤：${params.stepKey}`);

    // 若前置节点尚未完成（如跳过空的会签节点），一并推进
    for (let i = 0; i <= targetIdx; i++) {
      if (nodes[i].status !== 'DONE') {
        nodes[i].status = 'DONE';
        nodes[i].completedAt = nodes[i].completedAt || nowIso;
        nodes[i].completedByName =
          i === targetIdx
            ? params.operatorName || nodes[i].assignees?.[0]?.displayName || params.operator.displayName
            : nodes[i].completedByName || '企业审批系统同步';
        if (i === targetIdx && params.comment) {
          nodes[i].comment = params.comment;
        }
      }
    }

    let nextStepKey: ApprovalStepKey | null = null;
    if (targetIdx + 1 < nodes.length) {
      if (nodes[targetIdx + 1].status === 'PENDING') {
        nodes[targetIdx + 1].status = 'IN_PROGRESS';
      }
      nextStepKey = nodes[targetIdx + 1].stepKey;
    }

    approval.workflowNodes = nodes;
    approval.currentStepKey = nextStepKey;
    const saved = await this.approvalRepo.save(approval);

    if (nextStepKey) {
      const nextNode = nodes.find((n) => n.stepKey === nextStepKey);
      if (nextNode) {
        this.notifyStepAssignees(saved, nextNode, params.operator, 'NEW_TASK').catch((err) =>
          this.logger.warn(`Notify next internal step failed: ${err?.message}`),
        );
      }
    }

    await this.auditService.append({
      operatorId: params.operator.id,
      operatorName: params.operator.displayName,
      operatorRoles: params.operator.roles,
      action: AuditAction.FILE_UPDATED,
      targetType: 'APPROVAL',
      targetId: approval.fileId,
      docNumber: approval.docNumber,
      versionNo: approval.versionNo,
      afterSummary: {
        action: 'APPROVAL_WORKFLOW_STEP_SYNCED',
        approvalNo: approval.approvalNo,
        externalApprovalNo: approval.externalApprovalNo,
        completedStep: nodes[targetIdx].stepName,
        nextStepKey,
        comment: params.comment || null,
      },
    });

    return { approval: saved, completedStep: nodes[targetIdx], nextStepKey };
  }

  /**
   * 生效发布时自动把对应审批单尚未完成的「发布」节点推进为 DONE（若 7 步审批已全部终审完结，则不回退节点状态）
   */
  async markPublishStepCompleted(fileId: string, versionId: string, operatorName: string) {
    const approval = await this.approvalRepo.findOne({
      where: { fileId, versionId },
      order: { createdAt: 'DESC' },
    });
    if (!approval || !Array.isArray(approval.workflowNodes)) return;

    const nowIso = new Date().toISOString();
    const nodes = approval.workflowNodes.map((n) => ({ ...n }));
    const pubIdx = nodes.findIndex((n) => n.stepKey === 'PUBLISH');
    if (pubIdx >= 0 && nodes[pubIdx].status !== 'DONE') {
      nodes[pubIdx].status = 'DONE';
      nodes[pubIdx].completedAt = nowIso;
      nodes[pubIdx].completedByName = operatorName;
      nodes[pubIdx].comment = '已正式发布生效并派发培训任务';
      if (pubIdx + 1 < nodes.length && nodes[pubIdx + 1].status === 'PENDING') {
        nodes[pubIdx + 1].status = 'IN_PROGRESS';
      }
      approval.workflowNodes = nodes;
      approval.currentStepKey = pubIdx + 1 < nodes.length ? nodes[pubIdx + 1].stepKey : null;
      await this.approvalRepo.save(approval);
    }
  }

  /**
   * 外部审批结果同步核心逻辑（Webhook 回调 / 企微回调 / 过渡期手工登记统一走此红线校验；同步覆盖合并审批的四阶表单）
   */
  async processDecision(params: {
    approvalId?: string;
    externalApprovalNo?: string;
    decision: 'APPROVED' | 'REJECTED';
    approverId?: string;
    approverWecomId?: string;
    approverName?: string;
    finalStepOperatorName?: string;
    comment?: string;
    rawPayload?: Record<string, any>;
    source: 'WEBHOOK_CALLBACK' | 'WECOM_CALLBACK' | 'MANUAL_REGISTER' | 'INTERNAL_WORKFLOW';
    operator: AuthUser;
    rejectedStepKey?: ApprovalStepKey;
  }) {
    let approval: Approval | null = null;
    if (params.approvalId) {
      approval = await this.approvalRepo.findOne({ where: { id: params.approvalId } });
    } else if (params.externalApprovalNo) {
      approval = await this.approvalRepo.findOne({
        where: { externalApprovalNo: params.externalApprovalNo },
        order: { createdAt: 'DESC' },
      });
    }
    if (!approval) {
      throw new NotFoundException('未找到匹配的外部审批关联单号');
    }
    if (approval.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(
        `审批单 ${approval.approvalNo} 已完结（当前状态：${approval.status}），不可重复回调`,
      );
    }

    const file = await this.fileRepo.findOne({ where: { id: approval.fileId } });
    const version = await this.versionRepo.findOne({ where: { id: approval.versionId } });
    if (!file || !version) throw new NotFoundException('关联文件或版本不存在');

    const targetStatus =
      params.decision === 'APPROVED' ? FileStatus.APPROVED : FileStatus.DRAFT;

    if (!ALLOWED_VERSION_TRANSITIONS[version.status]?.includes(targetStatus)) {
      throw new BadRequestException(
        `状态机红线拦截：版本 ${version.versionNo} 当前状态为 ${version.status}，不允许流转至 ${targetStatus}`,
      );
    }

    let resolvedApprover: User | null = null;
    if (params.approverId) {
      resolvedApprover = await this.userRepo.findOne({ where: { id: params.approverId } });
    } else if (params.approverWecomId) {
      resolvedApprover = await this.userRepo.findOne({
        where: { wecomUserId: params.approverWecomId },
      });
    }

    const finalApproverId = resolvedApprover?.id || params.approverId || params.operator.id;
    const finalApproverName =
      resolvedApprover?.displayName || params.approverName || params.operator.displayName;

    // 【不可绕过的合规红线】：职责分离（SoD）— 批准人绝对不能是文件起草人！
    const drafterUser = await this.userRepo.findOne({ where: { id: version.creatorId } });
    const isSamePerson =
      finalApproverId === version.creatorId ||
      (params.approverWecomId &&
        drafterUser?.wecomUserId &&
        params.approverWecomId === drafterUser.wecomUserId) ||
      (finalApproverName &&
        version.creatorName &&
        finalApproverName === version.creatorName &&
        finalApproverId === version.creatorId);

    if (params.decision === 'APPROVED' && isSamePerson) {
      await this.auditService.append({
        operatorId: params.operator.id,
        operatorName: params.operator.displayName,
        operatorRoles: params.operator.roles,
        action: AuditAction.APPROVAL_SOD_BLOCKED,
        targetType: 'APPROVAL',
        targetId: file.id,
        docNumber: file.docNumber,
        versionNo: version.versionNo,
        afterSummary: {
          reason: '批准人与起草人相同，触发职责分离(SoD)红线拦截',
          drafterId: version.creatorId,
          attemptedApproverId: finalApproverId,
          externalApprovalNo: approval.externalApprovalNo,
        },
      });
      throw new ForbiddenException(
        `合规红线拦截（职责分离 SoD）：批准人 [${finalApproverName}] 不能是文件起草人 [${version.creatorName}]`,
      );
    }

    const decidedAt = new Date().toISOString();
    const signatureHash = generateApprovalSignatureHash({
      fileId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      approverId: finalApproverId,
      approverName: finalApproverName,
      externalApprovalNo: approval.externalApprovalNo,
      decision: params.decision,
      decidedAtIso: decidedAt,
    });

    const beforeStatus = version.status;
    const isPostgres = this.dataSource.options.type === 'postgres';

    // 使用数据库事务原子完成：审批单落锤 + 7 步节点推进 + 主版本与合并四阶表单状态同步
    const { savedApproval, savedVersion, savedFile, updatedBundledDocs } =
      await this.dataSource.transaction(async (manager) => {
        const txApprovalRepo = manager.getRepository(Approval);
        const txVersionRepo = manager.getRepository(FileVersion);
        const txFileRepo = manager.getRepository(QmsFile);

        const lockedApproval = await txApprovalRepo.findOne({
          where: { id: approval.id },
          ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
        });
        if (!lockedApproval || lockedApproval.status !== ApprovalStatus.PENDING) {
          throw new BadRequestException(
            `审批单 ${approval.approvalNo} 已完结，不可重复回调`,
          );
        }

        const lockedVer = await txVersionRepo.findOne({
          where: { id: version.id },
          ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
        });
        if (!lockedVer || !ALLOWED_VERSION_TRANSITIONS[lockedVer.status]?.includes(targetStatus)) {
          throw new BadRequestException(
            `状态机红线拦截：版本 ${version.versionNo} 状态已变化，无法流转至 ${targetStatus}`,
          );
        }

        const lockedFile = await txFileRepo.findOne({
          where: { id: file.id },
          ...(isPostgres ? { lock: { mode: 'pessimistic_write' } } : {}),
        });
        if (!lockedFile) throw new NotFoundException('关联文件不存在');

        const isInternalFlow = lockedApproval.externalSystem === 'QMS_INTERNAL';

        // 同步 7 步工作流节点状态（第 7 步「宣贯确认」为终审，批准落锤时全部 7 步均标记为 DONE）
        if (Array.isArray(lockedApproval.workflowNodes) && lockedApproval.workflowNodes.length > 0) {
          const nodes = lockedApproval.workflowNodes.map((n) => ({ ...n }));
          if (params.decision === 'APPROVED') {
            for (let i = 0; i < nodes.length; i++) {
              if (nodes[i].status !== 'DONE') {
                nodes[i].status = 'DONE';
                nodes[i].completedAt = nodes[i].completedAt || decidedAt;
                nodes[i].completedByName =
                  nodes[i].stepKey === 'APPROVE'
                    ? finalApproverName
                    : nodes[i].stepKey === 'TRAIN_CONFIRM'
                      ? params.finalStepOperatorName ||
                        nodes[i].assignees?.[0]?.displayName ||
                        finalApproverName
                      : nodes[i].completedByName ||
                        nodes[i].assignees?.[0]?.displayName ||
                        (isInternalFlow ? 'QMS-DMS 站内审批流' : '企业审批系统');
                if (nodes[i].stepKey === 'TRAIN_CONFIRM' && params.comment) {
                  nodes[i].comment = params.comment;
                }
              }
            }
            lockedApproval.workflowNodes = nodes;
            lockedApproval.currentStepKey = null;
          } else {
            const rejKey = params.rejectedStepKey || lockedApproval.currentStepKey || 'APPROVE';
            const rejIdx = nodes.findIndex((n) => n.stepKey === rejKey);
            if (rejIdx >= 0) {
              nodes[rejIdx].status = 'REJECTED';
              nodes[rejIdx].completedAt = decidedAt;
              nodes[rejIdx].completedByName = finalApproverName;
              nodes[rejIdx].comment =
                params.comment || (isInternalFlow ? '站内审批驳回' : '外部审批驳回');
            }
            lockedApproval.workflowNodes = nodes;
            lockedApproval.currentStepKey = null;
          }
        }

        lockedApproval.status =
          params.decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED;
        lockedApproval.approverId = finalApproverId;
        lockedApproval.approverName = finalApproverName;
        lockedApproval.comment =
          params.comment ||
          (params.decision === 'APPROVED'
            ? isInternalFlow
              ? 'QMS-DMS 站内审批终审通过'
              : '外部审批通过'
            : isInternalFlow
              ? 'QMS-DMS 站内审批驳回'
              : '外部审批驳回');
        lockedApproval.signatureHash = signatureHash;
        lockedApproval.decidedAt = decidedAt;
        lockedApproval.rawCallbackPayload = {
          source: params.source,
          ...(params.rawPayload || {}),
        };
        const outApproval = await txApprovalRepo.save(lockedApproval);

        lockedVer.status = targetStatus;
        if (params.decision === 'APPROVED') {
          lockedVer.approvedById = finalApproverId;
          lockedVer.approvedByName = finalApproverName;
          lockedVer.approvalSignatureHash = signatureHash;
          lockedVer.approvedAt = decidedAt;
        } else {
          lockedVer.changeSummary = `${lockedVer.changeSummary || ''}\n[审批驳回 ${decidedAt.slice(0, 10)} ${finalApproverName}]: ${outApproval.comment}`.trim();
        }
        const outVersion = await txVersionRepo.save(lockedVer);

        let outFile = lockedFile;
        if (!lockedFile.currentEffectiveVersionId) {
          lockedFile.status = targetStatus;
          outFile = await txFileRepo.save(lockedFile);
        }

        // 合并审批的四阶表单 (FM) 原子同步状态与电子签名存证！
        const bundledUpdated: string[] = [];
        for (const item of lockedApproval.bundledItems || []) {
          const bVer = await txVersionRepo.findOne({ where: { id: item.versionId } });
          const bFile = await txFileRepo.findOne({ where: { id: item.fileId } });
          if (bVer && ALLOWED_VERSION_TRANSITIONS[bVer.status]?.includes(targetStatus)) {
            bVer.status = targetStatus;
            if (params.decision === 'APPROVED') {
              bVer.approvedById = finalApproverId;
              bVer.approvedByName = finalApproverName;
              bVer.approvalSignatureHash = signatureHash;
              bVer.approvedAt = decidedAt;
            }
            await txVersionRepo.save(bVer);
            if (bFile && !bFile.currentEffectiveVersionId) {
              bFile.status = targetStatus;
              await txFileRepo.save(bFile);
            }
            bundledUpdated.push(item.docNumber);
          }
        }

        return {
          savedApproval: outApproval,
          savedVersion: outVersion,
          savedFile: outFile,
          updatedBundledDocs: bundledUpdated,
        };
      });

    await this.auditService.append({
      operatorId: params.operator.id,
      operatorName: params.operator.displayName,
      operatorRoles: params.operator.roles,
      action:
        params.decision === 'APPROVED'
          ? AuditAction.APPROVAL_APPROVED
          : AuditAction.APPROVAL_REJECTED,
      targetType: 'APPROVAL',
      targetId: savedFile.id,
      docNumber: savedFile.docNumber,
      versionNo: savedVersion.versionNo,
      beforeSummary: { versionStatus: beforeStatus },
      afterSummary: {
        versionStatus: targetStatus,
        externalApprovalNo: savedApproval.externalApprovalNo,
        approverName: finalApproverName,
        signatureHash,
        comment: savedApproval.comment,
        bundledFormsSynced: updatedBundledDocs,
        source: params.source,
      },
    });

    let preGeneratedTrainings = 0;
    if (params.decision === 'APPROVED' && savedFile.requireTrainingBeforeEffective) {
      const tasks = await this.trainingsService.generateForVersion(
        savedFile,
        savedVersion,
        params.operator,
      );
      preGeneratedTrainings = tasks.length;
    }

    if (savedApproval.externalSystem === 'QMS_INTERNAL') {
      this.notifyOutcomeToDrafter(
        savedApproval,
        params.decision,
        params.operator,
        savedApproval.comment,
      ).catch((err) => this.logger.warn(`Notify outcome to drafter failed: ${err?.message}`));
    }

    return {
      approval: savedApproval,
      version: savedVersion,
      signatureHash,
      updatedBundledDocs,
      preGeneratedTrainings,
    };
  }

  /**
   * 站内/外部审批节点待办自动推送助手（企微应用消息 + 群机器人；未配置通道时静默记录回执，不阻断业务）
   */
  private async notifyStepAssignees(
    approval: Approval,
    node: ApprovalWorkflowNode,
    operator: AuthUser,
    kind: 'NEW_TASK' | 'NUDGE',
  ) {
    const signedIds = new Set(
      (node.signRecords || [])
        .filter((r) => r.decision === 'APPROVED')
        .map((r) => r.userId),
    );
    const pending = (node.assignees || []).filter((a) => !signedIds.has(a.userId));
    const targets = pending.length ? pending : node.assignees || [];
    const recipientNames = targets.map((t) => t.displayName).join('、') || '指定审批人';
    const wecomIds = targets.map((t) => t.wecomUserId || '').filter(Boolean);
    const prefix = kind === 'NUDGE' ? '【审批催办】' : '【待您审批】';
    const modeText = approval.externalSystem === 'QMS_INTERNAL' ? 'QMS-DMS 站内审批流' : '企业 OA 审批流';
    const title = `${prefix}${approval.docNumber} (${approval.versionNo}) - ${node.stepName}`;
    const markdown = [
      `> **受控文件**：${approval.docNumber} · ${approval.docTitle} (${approval.versionNo})`,
      `> **审批模式**：${modeText}（单号：${approval.externalApprovalNo}）`,
      `> **当前节点**：${node.stepName}`,
      `> **待签批人**：${recipientNames}`,
      `> **起草人 / 发起人**：${approval.drafterName}`,
      kind === 'NUDGE'
        ? `> **催办人**：${operator.displayName}（请尽快登录 QMS-DMS「审批状态查询」完成签批）`
        : `> 请登录 QMS-DMS「审批状态查询」或对应文件详情页完成在线签批。`,
    ].join('\n');

    const receipt = await this.notificationsService.dispatchAlert({
      eventType: kind === 'NUDGE' ? 'APPROVAL_STEP_NUDGE' : 'APPROVAL_STEP_ASSIGNED',
      title,
      markdown,
      targetWecomUserIds: wecomIds,
      operator,
      writeAudit: kind === 'NUDGE',
    });

    return {
      recipients: recipientNames,
      stepName: node.stepName,
      messageText: `${title}\n${markdown.replace(/^> /gm, '')}`,
      ...receipt,
    };
  }

  private async notifyOutcomeToDrafter(
    approval: Approval,
    decision: 'APPROVED' | 'REJECTED',
    operator: AuthUser,
    comment?: string,
  ) {
    const drafter = await this.userRepo.findOne({ where: { id: approval.drafterId } });
    const title =
      decision === 'APPROVED'
        ? `【审批已通过】${approval.docNumber} (${approval.versionNo})`
        : `【审批已驳回】${approval.docNumber} (${approval.versionNo})`;
    const markdown = [
      `> **受控文件**：${approval.docNumber} · ${approval.docTitle} (${approval.versionNo})`,
      `> **流程单号**：${approval.externalApprovalNo}`,
      `> **最终结论**：${decision === 'APPROVED' ? '已终审批准（可由文控发布生效）' : '已驳回退回草稿'}`,
      `> **处理人**：${operator.displayName}`,
      comment ? `> **审批意见**：${comment}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    await this.notificationsService.dispatchAlert({
      eventType: decision === 'APPROVED' ? 'APPROVAL_FINAL_APPROVED' : 'APPROVAL_REJECTED',
      title,
      markdown,
      targetWecomUserIds: drafter?.wecomUserId ? [drafter.wecomUserId] : [],
      operator,
      writeAudit: false,
    });
  }

  /**
   * 一键催办当前进行中的审批节点待办人员
   */
  async nudgeApproval(approvalId: string, operator: AuthUser) {
    const isAuditorOnly =
      operator.roles.includes(RoleCode.AUDITOR) && operator.roles.length === 1;
    if (isAuditorOnly) {
      throw new ForbiddenException('外审员为只读权限，禁止发送催办');
    }
    const approval = await this.approvalRepo.findOne({ where: { id: approvalId } });
    if (!approval) throw new NotFoundException('未找到匹配的审批流程单');
    if (approval.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException('该审批单已完结，无需催办');
    }
    const activeNode = (approval.workflowNodes || []).find((n) => n.status === 'IN_PROGRESS');
    if (!activeNode) {
      throw new BadRequestException('当前无进行中的待签批步骤');
    }

    const res = await this.notifyStepAssignees(approval, activeNode, operator, 'NUDGE');
    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.FILE_UPDATED,
      targetType: 'APPROVAL',
      targetId: approval.fileId,
      docNumber: approval.docNumber,
      versionNo: approval.versionNo,
      afterSummary: {
        action: 'APPROVAL_NUDGE_SENT',
        approvalNo: approval.approvalNo,
        stepName: activeNode.stepName,
        recipients: res.recipients,
        mode: res.mode,
      },
    });
    return res;
  }

  /**
   * 发起人 / 管理员主动撤回审批中单据，原子回退主文件及合并四阶表单至草稿态
   */
  async withdrawApproval(params: {
    approvalId: string;
    reason?: string;
    operator: AuthUser;
  }) {
    const isAuditorOnly =
      params.operator.roles.includes(RoleCode.AUDITOR) && params.operator.roles.length === 1;
    if (isAuditorOnly) {
      throw new ForbiddenException('外审员为只读权限，禁止撤回审批');
    }
    const approval = await this.approvalRepo.findOne({ where: { id: params.approvalId } });
    if (!approval) throw new NotFoundException('未找到匹配的审批流程单');
    if (approval.status !== ApprovalStatus.PENDING) {
      throw new BadRequestException(`审批单 ${approval.approvalNo} 已完结，无法撤回`);
    }

    const canWithdraw =
      approval.drafterId === params.operator.id ||
      params.operator.roles.includes(RoleCode.ADMIN) ||
      params.operator.roles.includes(RoleCode.DOC_CONTROLLER);
    if (!canWithdraw) {
      throw new ForbiddenException('仅起草人本人、文控员或系统管理员可撤回审批中的单据');
    }

    const activeNode = (approval.workflowNodes || []).find((n) => n.status === 'IN_PROGRESS');
    const cleanReason = (params.reason || '').trim() || '发起人主动撤回修改内容';

    return this.processDecision({
      approvalId: approval.id,
      decision: 'REJECTED',
      approverId: params.operator.id,
      approverName: params.operator.displayName,
      comment: `【主动撤回】${cleanReason}`,
      source: approval.externalSystem === 'QMS_INTERNAL' ? 'INTERNAL_WORKFLOW' : 'MANUAL_REGISTER',
      operator: params.operator,
      rejectedStepKey: activeNode?.stepKey,
    });
  }

  /**
   * 校验外部 Webhook 回调 HMAC 签名（同时联动环境变量 ALLOW_UNSIGNED_WEBHOOK_DEMO 与后台参数 webhook_strict_hmac）
   */
  async verifyWebhookRequest(rawPayload: string, signature?: string) {
    const secret =
      this.config.get<string>('APPROVAL_WEBHOOK_SECRET') || 'qms-webhook-secret-2026';
    const envRequireHmac = this.config.get<string>('ALLOW_UNSIGNED_WEBHOOK_DEMO') === 'false';
    const settingStrictHmac =
      (await this.settingsService.getRawValue('webhook_strict_hmac')).trim() === 'true';
    const requireStrictHmac =
      process.env.NODE_ENV === 'production' || envRequireHmac || settingStrictHmac;

    if (!signature) {
      if (!requireStrictHmac) return true;
      throw new UnauthorizedException('缺少 X-QMS-Signature 签名头（已启用强制 HMAC 验签）');
    }
    const ok = verifyHmacSignature(rawPayload, signature, secret);
    if (!ok) {
      throw new UnauthorizedException('Webhook HMAC 签名校验失败');
    }
    return true;
  }
}
