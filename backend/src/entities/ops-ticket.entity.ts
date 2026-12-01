import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export type OpsTicketStatus =
  | 'AWAITING_CONFIRM'
  | 'PENDING_APPROVAL'
  | 'EXECUTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'FAILED';

@Entity('ops_tickets')
@Index(['status', 'createdAt'])
export class OpsTicket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 40 })
  ticketNo: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  requesterId: string;

  @Column({ type: 'varchar', length: 80 })
  requesterName: string;

  @Column({ type: 'varchar', length: 80 })
  requesterDepartment: string;

  @Column({ type: 'simple-json' })
  requesterRoles: string[];

  @Column({ type: 'text' })
  rawPrompt: string;

  @Column({ type: 'varchar', length: 64 })
  toolName: string;

  @Column({ type: 'varchar', length: 180 })
  actionTitle: string;

  @Column({ type: 'varchar', length: 16, default: 'MEDIUM' })
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';

  @Column({ type: 'simple-json' })
  params: Record<string, any>;

  @Column({ type: 'simple-json', nullable: true })
  previewSummary: Record<string, any> | null;

  @Index()
  @Column({ type: 'varchar', length: 24, default: 'AWAITING_CONFIRM' })
  status: OpsTicketStatus;

  @Column({ type: 'varchar', length: 40, default: 'LOCAL_OPS_ENGINE' })
  aiRoutingChannel: string;

  @Column({ type: 'varchar', length: 80, default: 'qms-ops-planner-v1.0' })
  aiModelVersion: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  approverId: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  approverName: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  executedAt: string | null;

  @Column({ type: 'simple-json', nullable: true })
  executionResult: Record<string, any> | null;

  @Column({ type: 'text', nullable: true })
  decisionNote: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
