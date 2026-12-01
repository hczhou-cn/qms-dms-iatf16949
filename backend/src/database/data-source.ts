import 'reflect-metadata';
import { DataSource } from 'typeorm';
import * as path from 'path';
import {
  AiRecord,
  Approval,
  AuditLog,
  FileVersion,
  OpsTicket,
  QmsFile,
  QmsOrganization,
  QmsProcess,
  QmsSite,
  Role,
  SystemSetting,
  Template,
  Training,
  User,
} from '../entities';

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USER || 'qms_admin',
  password: process.env.DB_PASSWORD || 'qms_secure_2026',
  database: process.env.DB_NAME || 'qms_dms',
  entities: [
    Role,
    User,
    Template,
    QmsFile,
    FileVersion,
    Approval,
    AuditLog,
    Training,
    AiRecord,
    SystemSetting,
    QmsProcess,
    QmsSite,
    QmsOrganization,
    OpsTicket,
  ],
  migrations: [path.join(__dirname, 'migrations', '*{.ts,.js}')],
  synchronize: false,
  logging: process.env.DB_LOGGING === 'true',
});
