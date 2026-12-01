import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

@Entity('system_settings')
export class SystemSetting {
  @PrimaryColumn({ type: 'varchar', length: 80 })
  key: string;

  @Column({ type: 'varchar', length: 30 })
  category: string; // ORG | COMPLIANCE | INTEGRATION | AI

  @Column({ type: 'varchar', length: 120 })
  label: string;

  @Column({ type: 'text', default: '' })
  value: string;

  @Column({ type: 'varchar', length: 20, default: 'string' })
  valueType: string; // string | number | boolean | select

  @Column({ type: 'simple-json', nullable: true })
  options: string[];

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'boolean', default: false })
  isReadOnly: boolean; // 合规红线类参数锁定只读，禁止通过配置绕过

  @Column({ type: 'varchar', length: 80, nullable: true })
  updatedByName: string;

  @UpdateDateColumn()
  updatedAt: Date;
}
