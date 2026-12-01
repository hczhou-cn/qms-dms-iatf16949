import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

@Entity('qms_processes')
export class QmsProcess {
  @PrimaryColumn({ type: 'varchar', length: 20 })
  code: string; // 如 COP01, SP01, MP01

  @Column({ type: 'varchar', length: 16 })
  group: 'COP' | 'SP' | 'MP';

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'varchar', length: 160 })
  fullName: string;

  @Column({ type: 'varchar', length: 80, default: '质量部' })
  owner: string;

  @Column({ type: 'varchar', length: 80, default: '质量部' })
  dept: string;

  @Column({ type: 'varchar', length: 80, default: '过程达成率' })
  kpiName: string;

  @Column({ type: 'varchar', length: 40, default: '98.0%' })
  kpiValue: string;

  @Column({ type: 'simple-json', nullable: true })
  clauses: string[];

  @Column({ type: 'simple-json', nullable: true })
  inputs: string[];

  @Column({ type: 'simple-json', nullable: true })
  outputs: string[];

  @Column({ type: 'simple-json', nullable: true })
  methods: string[];

  @Column({ type: 'simple-json', nullable: true })
  resources: string[];

  @Column({ type: 'int', default: 100 })
  sortOrder: number;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @UpdateDateColumn()
  updatedAt: Date;
}
