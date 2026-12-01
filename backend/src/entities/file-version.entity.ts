import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { FileStatus } from '../common/enums';
import { QmsFile } from './file.entity';

@Entity('file_versions')
@Index(['fileId', 'versionNo'], { unique: true })
export class FileVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  fileId: string;

  @ManyToOne(() => QmsFile, (file) => file.versions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'fileId' })
  file: QmsFile;

  @Column({ type: 'varchar', length: 20 })
  versionNo: string; // V1.0, V2.0...

  @Index()
  @Column({ type: 'varchar', length: 20, default: FileStatus.DRAFT })
  status: FileStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  storageKey: string; // MinIO 对象键或本地附件路径

  @Column({ type: 'varchar', length: 255, nullable: true })
  originalFileName: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  mimeType: string;

  @Column({ type: 'varchar', length: 600, nullable: true })
  wecomDocUrl: string; // 企业微信文档 / 腾讯文档在线协同编辑链接

  @Column({ type: 'text', nullable: true })
  textContent: string; // 纯文本正文快照（用于版本比对、全文检索、格式检查、AI分析）

  @Column({ type: 'text', nullable: true })
  richContent: string; // 站内富文本受控正文 HTML（支持标题、工艺参数表、工序流程图与警示块）

  @Column({ type: 'text', nullable: true })
  changeSummary: string; // 变更说明（升版原因及人工确认后的影响说明）

  @Column({ type: 'varchar', length: 64, nullable: true })
  templateId: string;

  @Column({ type: 'boolean', default: false })
  formatCheckPassed: boolean;

  @Column({ type: 'simple-json', nullable: true })
  formatCheckReport: Record<string, any>;

  @Column({ type: 'varchar', length: 64 })
  creatorId: string; // 起草人ID（用于审批红线校验：批准人 != 起草人）

  @Column({ type: 'varchar', length: 80 })
  creatorName: string;

  @Column({ type: 'simple-json', nullable: true })
  reviewerIds: string[];

  @Column({ type: 'varchar', length: 64, nullable: true })
  approvedById: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  approvedByName: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  approvalSignatureHash: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  approvedAt: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  effectiveAt: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  obsoletedAt: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  obsoleteReason: string;

  @Column({ type: 'boolean', default: false })
  isLocked: boolean; // 已生效/已作废版本强制只读锁定

  @Column({ type: 'int', default: 1 })
  revisionLock: number; // 乐观锁版本号：多人并发编辑同一草稿时防止无声覆盖

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
