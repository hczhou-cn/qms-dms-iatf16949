import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { AiTaskType, ConfidentialityLevel } from '../common/enums';

/**
 * AI 建议存档表（合规红线：AI 永远只输出草稿/建议，不签名、不批准、不直接改已生效内容；
 * 建议内容、提示词版本、模型版本、人工修改与确认记录必须与文件版本永久一起存档）
 */
@Entity('ai_records')
export class AiRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  fileId: string;

  @Index()
  @Column({ type: 'varchar', length: 64, nullable: true })
  versionId: string;

  @Column({ type: 'varchar', length: 80 })
  docNumber: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  versionNo: string;

  @Column({ type: 'varchar', length: 40 })
  taskType: AiTaskType;

  @Column({ type: 'varchar', length: 30 })
  confidentialityLevel: ConfidentialityLevel;

  @Column({ type: 'boolean', default: false })
  blockedPublicCloud: boolean; // 是否触发保密/IATF红线阻止外发公有云

  @Column({ type: 'varchar', length: 40 })
  routingChannel: string; // LOCAL_RULE_ENGINE | LOCAL_OLLAMA | CN_LLM_API

  @Column({ type: 'varchar', length: 80 })
  modelVersion: string;

  @Column({ type: 'varchar', length: 40 })
  promptVersion: string;

  @Column({ type: 'text', nullable: true })
  inputSnapshot: string;

  @Column({ type: 'simple-json' })
  suggestionPayload: Record<string, any>;

  @Column({ type: 'boolean', default: false })
  humanConfirmed: boolean;

  @Column({ type: 'simple-json', nullable: true })
  humanModifiedPayload: Record<string, any>;

  @Column({ type: 'varchar', length: 64, nullable: true })
  confirmedById: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  confirmedByName: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  confirmedAt: string;

  @Column({ type: 'varchar', length: 64 })
  requestedById: string;

  @Column({ type: 'varchar', length: 80 })
  requestedByName: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
