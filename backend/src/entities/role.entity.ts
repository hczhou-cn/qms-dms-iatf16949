import { Entity, PrimaryColumn, Column, CreateDateColumn } from 'typeorm';
import { RoleCode } from '../common/enums';

@Entity('roles')
export class Role {
  @PrimaryColumn({ type: 'varchar', length: 40 })
  code: RoleCode;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'simple-json', nullable: true })
  permissions: string[];

  @CreateDateColumn()
  createdAt: Date;
}
