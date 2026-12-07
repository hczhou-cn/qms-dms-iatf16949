import { Body, Controller, Get, Headers, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalsService } from './approvals.service';
import { CurrentUser, Public, Roles, AuthUser } from '../../common/decorators';
import { ApprovalStatus, RoleCode } from '../../common/enums';
import {
  InternalApprovalActionDto,
  ManualRegisterApprovalDto,
  SyncWorkflowStepDto,
  WebhookCallbackDto,
  WebhookSyncStepDto,
  WecomWebhookDto,
  WithdrawApprovalDto,
} from './dto/approval.dto';

@ApiTags('双模式审批流（系统内置 / 企业 OA 回调）')
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @ApiBearerAuth()
  @Get()
  list(
    @Query('status') status?: ApprovalStatus,
    @Query('fileId') fileId?: string,
    @Query('mode') mode?: 'INTERNAL_QMS' | 'EXTERNAL_OA',
  ) {
    return this.approvalsService.list({ status, fileId, mode });
  }

  /**
   * QMS-DMS 系统内置审批流：当前节点审批人在线签批（同意 / 驳回），实时同步至审批状态台账与文件状态机
   */
  @ApiBearerAuth()
  @Post(':id/internal-action')
  internalAction(
    @Param('id') id: string,
    @Body() body: InternalApprovalActionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.approvalsService.handleInternalAction({
      approvalId: id,
      decision: body.decision,
      stepKey: body.stepKey,
      comment: body.comment,
      operator: user,
    });
  }

  /**
   * 发起人 / 管理员主动撤回审批中单据至草稿态（支持站内及在途审批单，写入不可篡改审计追踪）
   */
  @ApiBearerAuth()
  @Post(':id/withdraw')
  withdraw(
    @Param('id') id: string,
    @Body() body: WithdrawApprovalDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.approvalsService.withdrawApproval({
      approvalId: id,
      reason: body?.reason,
      operator: user,
    });
  }

  /**
   * 一键催办当前进行中节点的待签批人员（通过企微应用/群机器人推送并记录审计追踪）
   */
  @ApiBearerAuth()
  @Post(':id/nudge')
  nudge(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.approvalsService.nudgeApproval(id, user);
  }

  /**
   * 外部企业审批系统节点级状态机 Webhook 同步接口（支持 HMAC-SHA256 验签；静态路由置于 :id 参数路由之前）
   */
  @Public()
  @Post('webhook/sync-step')
  async webhookSyncStep(
    @Body() body: WebhookSyncStepDto,
    @Headers('x-qms-signature') signature?: string,
    @Req() req?: any,
  ) {
    const rawPayload = req?.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    await this.approvalsService.verifyWebhookRequest(rawPayload, signature);
    return this.approvalsService.syncWorkflowStep({
      externalApprovalNo: body.externalApprovalNo,
      stepKey: body.stepKey,
      status: body.status,
      operatorId: body.operatorId,
      operatorWecomId: body.operatorWecomId,
      operatorName: body.operatorName || '企业审批系统节点同步',
      comment: body.comment,
      source: 'WEBHOOK_STEP_SYNC',
      operator: {
        id: body.operatorId || 'SYSTEM_WEBHOOK',
        username: 'webhook_bridge',
        displayName: body.operatorName || '企业审批节点回调',
        department: '系统接口',
        roles: [RoleCode.DOC_CONTROLLER],
      },
    });
  }

  /**
   * 过渡/桥接：手工同步 7 步审批流的单个外部节点状态（开始 → 文控审核 → 会签 → 批准 → 发布 → 文件宣贯 → 宣贯确认）
   */
  @ApiBearerAuth()
  @Post(':id/sync-step')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  syncStep(
    @Param('id') id: string,
    @Body() body: SyncWorkflowStepDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.approvalsService.syncWorkflowStep({
      approvalId: id,
      stepKey: body.stepKey,
      status: body.status,
      operatorId: body.operatorId,
      operatorWecomId: body.operatorWecomId,
      operatorName: body.operatorName,
      comment: body.comment,
      source: 'MANUAL_STEP_SYNC',
      operator: user,
    });
  }

  /**
   * 过渡方案：手工登记外部审批结果（适用于外部OA暂未开放API的阶段）
   */
  @ApiBearerAuth()
  @Post(':id/manual-register')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  manualRegister(
    @Param('id') id: string,
    @Body() body: ManualRegisterApprovalDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.approvalsService.processDecision({
      approvalId: id,
      decision: body.decision,
      approverId: body.approverId || user.id,
      approverName: body.approverName || user.displayName,
      comment: body.comment,
      source: 'MANUAL_REGISTER',
      operator: user,
    });
  }

  /**
   * 预留标准外部审批流 Webhook 回调接口（支持 HMAC-SHA256 签名验签）
   */
  @Public()
  @Post('webhook/callback')
  async webhookCallback(
    @Body() body: WebhookCallbackDto,
    @Headers('x-qms-signature') signature?: string,
    @Req() req?: any,
  ) {
    const rawPayload = req?.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    await this.approvalsService.verifyWebhookRequest(rawPayload, signature);
    return this.approvalsService.processDecision({
      externalApprovalNo: body.externalApprovalNo,
      decision: body.decision,
      approverId: body.approverId,
      approverWecomId: body.approverWecomId,
      approverName: body.approverName || '外部审批系统批准人',
      comment: body.comment,
      rawPayload: body,
      source: 'WEBHOOK_CALLBACK',
      operator: {
        id: body.approverId || 'SYSTEM_WEBHOOK',
        username: 'webhook_bridge',
        displayName: body.approverName || '外部审批回调桥接',
        department: '系统接口',
        roles: [RoleCode.DOC_CONTROLLER],
      },
    });
  }

  /**
   * 预留企业微信自带审批事件回调适配器
   */
  @Public()
  @Post('webhook/wecom')
  async wecomApprovalWebhook(
    @Body() body: WecomWebhookDto,
    @Headers('x-qms-signature') signature?: string,
    @Req() req?: any,
  ) {
    const rawPayload = req?.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    await this.approvalsService.verifyWebhookRequest(rawPayload, signature);
    const decision = body.SpStatus === 2 ? 'APPROVED' : 'REJECTED';
    return this.approvalsService.processDecision({
      externalApprovalNo: body.SpNo,
      decision,
      approverWecomId: body.ApproverUserId,
      approverName: body.ApproverName || '企微审批批准人',
      comment: body.Speech || (decision === 'APPROVED' ? '企微审批通过' : '企微审批驳回'),
      rawPayload: body,
      source: 'WECOM_CALLBACK',
      operator: {
        id: 'WECOM_APPROVAL_BOT',
        username: 'wecom_bot',
        displayName: body.ApproverName || '企微审批回调',
        department: '企业微信',
        roles: [RoleCode.DOC_CONTROLLER],
      },
    });
  }
}
