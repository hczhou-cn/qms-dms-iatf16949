import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { RoleCode } from '../common/enums';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64 })
  username: string;

  @Column({ type: 'varchar', length: 120 })
  passwordHash: string;

  @Column({ type: 'varchar', length: 80 })
  displayName: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 80, nullable: true })
  wecomUserId: string;

  @Column({ type: 'varchar', length: 80 })
  department: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  jobTitle: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  email: string;

  @Column({ type: 'simple-json' })
  roles: RoleCode[];

  @Column({ type: 'simple-json', nullable: true })
  authorizedSiteCodes: string[] | null; // 多厂区数据权限隔离：null / ['ALL'] = 全集团；['HQ'] / ['SZ'] = 指定厂区

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ type: 'int', default: 1 })
  tokenVersion: number; // 会话版本号：改密/退出/停用时自增，立即吊销该账号所有旧 JWT

  @Column({ type: 'boolean', default: false })
  mustChangePassword: boolean; // 首次登录或管理员重置后强制修改密码标记

  @Column({ type: 'varchar', length: 40, nullable: true })
  lastSyncedAt: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
