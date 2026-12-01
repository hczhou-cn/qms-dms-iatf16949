import { Body, Controller, Get, Headers, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalsService } from './approvals.service';
import { CurrentUser, Public, Roles, AuthUser } from '../../common/decorators';
import { ApprovalStatus, RoleCode } from '../../common/enums';
import {
  ManualRegisterApprovalDto,
  SyncWorkflowStepDto,
  WebhookCallbackDto,
  WebhookSyncStepDto,
  WecomWebhookDto,
} from './dto/approval.dto';

@ApiTags('外部审批同步与回调桥接')
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @ApiBearerAuth()
  @Get()
  list(
    @Query('status') status?: ApprovalStatus,
    @Query('fileId') fileId?: string,
  ) {
    return this.approvalsService.list({ status, fileId });
  }

  /**
   * 外部企业审批系统节点级状态机 Webhook 同步接口（支持 HMAC-SHA256 验签；静态路由置于 :id 参数路由之前）
   */
  @Public()
  @Post('webhook/sync-step')
  webhookSyncStep(
    @Body() body: WebhookSyncStepDto,
    @Headers('x-qms-signature') signature?: string,
    @Req() req?: any,
  ) {
    const rawPayload = req?.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    this.approvalsService.verifyWebhookRequest(rawPayload, signature);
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
  webhookCallback(
    @Body() body: WebhookCallbackDto,
    @Headers('x-qms-signature') signature?: string,
    @Req() req?: any,
  ) {
    const rawPayload = req?.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    this.approvalsService.verifyWebhookRequest(rawPayload, signature);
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
  wecomApprovalWebhook(
    @Body() body: WecomWebhookDto,
    @Headers('x-qms-signature') signature?: string,
    @Req() req?: any,
  ) {
    const rawPayload = req?.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    this.approvalsService.verifyWebhookRequest(rawPayload, signature);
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
