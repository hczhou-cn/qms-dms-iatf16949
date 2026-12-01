import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { AuditAction } from '../common/enums';

/**
 * 合规红线：审计追踪表（Append-Only，只追加，严禁修改和删除）
 * 每条记录与上一条记录形成 SHA-256 哈希链，外审可一键校验防篡改性
 */
@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'int' })
  seqNo: number; // 单调递增序列号，用于哈希链校验

  @Index()
  @Column({ type: 'varchar', length: 64 })
  operatorId: string;

  @Column({ type: 'varchar', length: 80 })
  operatorName: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  operatorRoles: string;

  @Index()
  @Column({ type: 'varchar', length: 50 })
  action: AuditAction;

  @Index()
  @Column({ type: 'varchar', length: 40 })
  targetType: string; // FILE | FILE_VERSION | APPROVAL | TRAINING | TEMPLATE | AI_RECORD | USER

  @Index()
  @Column({ type: 'varchar', length: 80 })
  targetId: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  docNumber: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  versionNo: string;

  @Column({ type: 'text', nullable: true })
  beforeSummary: string;

  @Column({ type: 'text', nullable: true })
  afterSummary: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ipAddress: string;

  @Column({ type: 'varchar', length: 64 })
  prevHash: string;

  @Column({ type: 'varchar', length: 64 })
  entryHash: string;

  @CreateDateColumn()
  createdAt: Date;
}
