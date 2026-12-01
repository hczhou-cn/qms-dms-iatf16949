import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

@Entity('qms_organizations')
export class QmsOrganization {
  @PrimaryColumn({ type: 'varchar', length: 30 })
  code: string; // 如 DEPT-QA, DEPT-PRD, ORG-HQ

  @Column({ type: 'varchar', length: 100 })
  name: string; // 如 质量部、生产部、研发中心

  @Column({ type: 'varchar', length: 20, default: 'HQ' })
  siteCode: string; // 所属厂区编码

  @Column({ type: 'varchar', length: 30, nullable: true })
  parentCode: string; // 上级组织编码

  @Column({ type: 'varchar', length: 80, nullable: true })
  managerName: string; // 负责人

  @Column({ type: 'int', default: 100 })
  sortOrder: number;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @UpdateDateColumn()
  updatedAt: Date;
}
