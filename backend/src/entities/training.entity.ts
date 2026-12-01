import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { TrainingStatus } from '../common/enums';

export interface TrainingQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
}

@Entity('trainings')
@Index(['fileId', 'versionId', 'userId'], { unique: true })
export class Training {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  fileId: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  versionId: string;

  @Column({ type: 'varchar', length: 80 })
  docNumber: string;

  @Column({ type: 'varchar', length: 200 })
  docTitle: string;

  @Column({ type: 'varchar', length: 20 })
  versionNo: string;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  userId: string;

  @Column({ type: 'varchar', length: 80 })
  userName: string;

  @Column({ type: 'varchar', length: 80 })
  department: string;

  @Index()
  @Column({ type: 'varchar', length: 20, default: TrainingStatus.NOT_STARTED })
  status: TrainingStatus;

  @Column({ type: 'boolean', default: false })
  requireExam: boolean;

  @Column({ type: 'int', nullable: true })
  examScore: number;

  @Column({ type: 'int', default: 80 })
  passScore: number;

  @Column({ type: 'simple-json', nullable: true })
  examQuestions: TrainingQuizQuestion[];

  @Column({ type: 'varchar', length: 40, nullable: true })
  dueDate: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  readAt: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  passedAt: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  acknowledgeNote: string; // 员工阅读确认签字备注

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
