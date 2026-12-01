import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { FileCategory } from '../common/enums';

export interface TemplateHeaderConfig {
  companyName: string;
  docNumberPattern: string;
  showControlledStamp: boolean;
  stampText: string;
  fields: string[]; // e.g. ['文件编号', '版本号', '生效日期', '页码', '受控状态']
}

@Entity('templates')
export class Template {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64 })
  code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  category: FileCategory;

  @Column({ type: 'varchar', length: 30 })
  numberingPrefix: string; // e.g. QM-, QP-, WI-, FM-, EX-

  @Column({ type: 'varchar', length: 20, default: 'V1.0' })
  templateVersion: string;

  @Column({ type: 'simple-json' })
  headerConfig: TemplateHeaderConfig;

  @Column({ type: 'simple-json' })
  requiredSections: string[];

  @Column({ type: 'text' })
  sampleContent: string;

  @Column({ type: 'text', nullable: true })
  richSampleContent: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  storageKey: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
