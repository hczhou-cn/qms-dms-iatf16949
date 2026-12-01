import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  OneToMany,
} from 'typeorm';
import {
  ConfidentialityLevel,
  FileCategory,
  FileStatus,
} from '../common/enums';
import { FileVersion } from './file-version.entity';

@Entity('files')
@Index(['siteCode', 'status'])
@Index(['department', 'status'])
@Index(['ownerId'])
export class QmsFile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 80 })
  docNumber: string; // 唯一受控编号，如 HQ-WI-COP04-0101 或 WI-PRD-001

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'HQ' })
  siteCode: string; // 厂区/基地编码（默认单厂 HQ，可扩多厂 PL2 等）

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'SP07' })
  processCode: string; // IATF 16949 过程代码：ALL00 / COP01-06 / SP01-13 / MP01-05

  @Column({ type: 'varchar', length: 16, default: 'WI' })
  docLevel: string; // 细分层级：QM / QP / TS / WI / SIP / SOP / FM / CK / EX

  @Index()
  @Column({ type: 'varchar', length: 64, nullable: true })
  parentFileId: string; // 挂载父程序文件ID（用于父子血缘拓扑与联动修订）

  @Column({ type: 'int', default: 1 })
  seqNo: number; // 过程/父子内流水号

  @Column({ type: 'text', nullable: true })
  cascadeAlert: string; // 父程序升版触发的下游待联动修订提示

  @Column({ type: 'varchar', length: 64, nullable: true })
  cascadeTaskNo: string; // 已下达的联动修订任务编号，如 REV-LINK-2026-001

  @Column({ type: 'varchar', length: 80, nullable: true })
  linkedIssueNo: string; // 可选关联外部问题/改善单号（轻关联，不做重型CAPA）

  @Index()
  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  category: FileCategory;

  @Index()
  @Column({ type: 'varchar', length: 80 })
  department: string; // 适用部门/归口部门

  @Column({ type: 'varchar', length: 20, default: 'V1.0' })
  currentVersion: string; // 当前有效版本号（或草稿阶段初始版本号）

  @Index()
  @Column({ type: 'varchar', length: 20, default: FileStatus.DRAFT })
  status: FileStatus; // 台账当前主状态

  @Column({ type: 'varchar', length: 40, nullable: true })
  effectiveDate: string; // YYYY-MM-DD

  @Index()
  @Column({ type: 'varchar', length: 40, nullable: true })
  reviewDate: string; // 复审日期 YYYY-MM-DD（提前30天提醒，逾期标红）

  @Column({ type: 'simple-json' })
  distributionScope: string[]; // 分发范围（部门列表，如 ['生产部','质量部'] 或 ['ALL']）

  @Column({ type: 'simple-json', nullable: true })
  trainingExtraUserIds: string[]; // 额外指定的培训人员 ID 列表（可精确叠加到部门范围之外）

  @Column({ type: 'simple-json', nullable: true })
  defaultWorkflowConfig: Record<string, string[]>; // 记录本文件上次配置的 7 步审批流各节点人员 ID，升版时自动继承

  @Column({
    type: 'varchar',
    length: 30,
    default: ConfidentialityLevel.INTERNAL,
  })
  confidentialityLevel: ConfidentialityLevel;

  @Column({ type: 'varchar', length: 64, nullable: true })
  isoClause: string; // 对应 ISO 9001 / IATF 16949 条款，如 "IATF 16949 7.5.3 / 8.5.1"

  @Column({ type: 'boolean', default: false })
  requireTrainingBeforeEffective: boolean; // 关键文件“培训合格才生效”门禁

  @Column({ type: 'boolean', default: false })
  requireTrainingExam: boolean; // 是否附带随堂测验

  @Column({ type: 'varchar', length: 64, nullable: true })
  templateId: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  currentEffectiveVersionId: string; // 当前唯一有效版本ID（一人一版核心指针）

  @Column({ type: 'varchar', length: 64, nullable: true })
  workingVersionId: string; // 正在修订/评审中的工作版本ID

  @Column({ type: 'varchar', length: 64 })
  ownerId: string; // 起草人/归口人ID

  @Column({ type: 'varchar', length: 80 })
  ownerName: string;

  @Column({ type: 'simple-json', nullable: true })
  reviewerIds: string[]; // 评审人ID列表（控制草稿可见性）

  @Column({ type: 'text', nullable: true })
  searchText: string; // 用于全文检索索引字段

  @OneToMany(() => FileVersion, (v) => v.file)
  versions: FileVersion[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
