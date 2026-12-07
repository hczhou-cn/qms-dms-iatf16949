import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { ApprovalStatus } from '../common/enums';

export type ApprovalStepKey =
  | 'START'
  | 'DCC_REVIEW'
  | 'COUNTERSIGN'
  | 'APPROVE'
  | 'PUBLISH'
  | 'TRAIN_DELIVER'
  | 'TRAIN_CONFIRM';

export type ApprovalNodeStatus = 'DONE' | 'IN_PROGRESS' | 'PENDING' | 'REJECTED';

export interface ApprovalWorkflowAssignee {
  userId: string;
  displayName: string;
  department?: string;
  jobTitle?: string;
  wecomUserId?: string;
}

export interface ApprovalStepSignRecord {
  userId: string;
  displayName: string;
  department?: string;
  decision: 'APPROVED' | 'REJECTED';
  comment?: string | null;
  signedAt: string;
  isAdminOverride?: boolean;
}

export interface ApprovalWorkflowNode {
  stepKey: ApprovalStepKey;
  stepName: string;
  roleHint?: string;
  assignees: ApprovalWorkflowAssignee[];
  status: ApprovalNodeStatus;
  completedAt?: string | null;
  completedByName?: string | null;
  comment?: string | null;
  signRecords?: ApprovalStepSignRecord[];
}

export interface BundledApprovalItem {
  fileId: string;
  versionId: string;
  docNumber: string;
  title: string;
  versionNo: string;
  category: string;
}

@Entity('approvals')
export class Approval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64 })
  approvalNo: string; // 本系统关联审批编号，如 APR-20261122-001

  @Index()
  @Column({ type: 'varchar', length: 64 })
  fileId: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  versionId: string;

  @Column({ type: 'varchar', length: 20 })
  versionNo: string;

  @Column({ type: 'varchar', length: 80 })
  docNumber: string;

  @Column({ type: 'varchar', length: 200 })
  docTitle: string;

  @Index()
  @Column({ type: 'varchar', length: 120 })
  externalApprovalNo: string; // 外部审批流单号（如企微/OA单号）或系统内置审批单号（INT-...）

  @Column({ type: 'varchar', length: 80, default: 'MANUAL_BRIDGE' })
  externalSystem: string; // QMS_INTERNAL | WECOM_APPROVAL | EXTERNAL_OA_WEBHOOK | MANUAL_BRIDGE

  @Column({ type: 'varchar', length: 64 })
  drafterId: string; // 起草人ID（冗余留证，用于不可绕过 SoD 校验）

  @Column({ type: 'varchar', length: 80 })
  drafterName: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  approverId: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  approverName: string;

  @Column({ type: 'varchar', length: 20, default: ApprovalStatus.PENDING })
  status: ApprovalStatus;

  @Column({ type: 'text', nullable: true })
  comment: string; // 审批意见 / 驳回原因

  @Column({ type: 'varchar', length: 120, nullable: true })
  signatureHash: string; // 电子签名存证哈希

  @Column({ type: 'varchar', length: 40, nullable: true })
  decidedAt: string;

  @Column({ type: 'simple-json', nullable: true })
  rawCallbackPayload: Record<string, any>;

  // 7 步标准 QMS 审批流节点配置与外部状态机同步进度
  @Column({ type: 'simple-json', nullable: true })
  workflowNodes: ApprovalWorkflowNode[];

  @Column({ type: 'varchar', length: 32, nullable: true })
  currentStepKey: ApprovalStepKey | null;

  // 合并在同一审批流内的附带四阶表单 (FM) 列表
  @Column({ type: 'simple-json', nullable: true })
  bundledItems: BundledApprovalItem[];

  // 推送至企业内部审批系统的状态与回执
  @Column({ type: 'varchar', length: 32, nullable: true })
  pushStatus: string | null;

  @Column({ type: 'simple-json', nullable: true })
  pushReceipt: Record<string, any> | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
