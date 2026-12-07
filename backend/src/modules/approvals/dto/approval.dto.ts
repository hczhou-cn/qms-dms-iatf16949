import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';

const STEP_KEYS = [
  'START',
  'DCC_REVIEW',
  'COUNTERSIGN',
  'APPROVE',
  'PUBLISH',
  'TRAIN_DELIVER',
  'TRAIN_CONFIRM',
] as const;

export class SyncWorkflowStepDto {
  @IsIn(STEP_KEYS)
  stepKey: (typeof STEP_KEYS)[number];

  @IsIn(['DONE', 'REJECTED'])
  status: 'DONE' | 'REJECTED';

  @IsOptional()
  @IsString()
  operatorId?: string;

  @IsOptional()
  @IsString()
  operatorWecomId?: string;

  @IsOptional()
  @IsString()
  operatorName?: string;

  @IsOptional()
  @IsString()
  comment?: string;
}

export class WebhookSyncStepDto extends SyncWorkflowStepDto {
  @IsString()
  @IsNotEmpty()
  externalApprovalNo: string;
}

export class InternalApprovalActionDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsIn(STEP_KEYS)
  stepKey?: (typeof STEP_KEYS)[number];

  @IsOptional()
  @IsString()
  comment?: string;
}

export class WithdrawApprovalDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ManualRegisterApprovalDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  approverId?: string;

  @IsOptional()
  @IsString()
  approverName?: string;

  @IsOptional()
  @IsString()
  comment?: string;
}

export class WebhookCallbackDto {
  @IsString()
  @IsNotEmpty()
  externalApprovalNo: string;

  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  approverWecomId?: string;

  @IsOptional()
  @IsString()
  approverId?: string;

  @IsOptional()
  @IsString()
  approverName?: string;

  @IsOptional()
  @IsString()
  comment?: string;
}

export class WecomWebhookDto {
  @IsString()
  @IsNotEmpty()
  SpNo: string;

  @Type(() => Number)
  @IsInt()
  SpStatus: number;

  @IsOptional()
  @IsString()
  ApproverUserId?: string;

  @IsOptional()
  @IsString()
  ApproverName?: string;

  @IsOptional()
  @IsString()
  Speech?: string;
}
