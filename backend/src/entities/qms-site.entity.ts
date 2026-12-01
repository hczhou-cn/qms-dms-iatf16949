import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

@Entity('qms_sites')
export class QmsSite {
  @PrimaryColumn({ type: 'varchar', length: 20 })
  code: string; // 如 HQ, PL2, SZ, HZB

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  region: string; // 如 华东/华南/西南

  @Column({ type: 'varchar', length: 200, nullable: true })
  address: string;

  @Column({ type: 'boolean', default: false })
  isDefault: boolean;

  @Column({ type: 'int', default: 100 })
  sortOrder: number;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @UpdateDateColumn()
  updatedAt: Date;
}
