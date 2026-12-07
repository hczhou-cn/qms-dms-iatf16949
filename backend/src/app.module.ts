import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as fs from 'fs';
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
} from './entities';
import { JwtAuthGuard, RolesGuard } from './common/guards';
import { SecurityAndRateLimitMiddleware } from './common/middleware/security.middleware';
import { AuditModule } from './modules/audit/audit.module';
import { StorageModule } from './modules/storage/storage.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { SettingsModule } from './modules/settings/settings.module';
import { MasterDataModule } from './modules/master-data/master-data.module';
import { TemplatesModule } from './modules/templates/templates.module';
import { TrainingsModule } from './modules/trainings/trainings.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { AiModule } from './modules/ai/ai.module';
import { FilesModule } from './modules/files/files.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SeedModule } from './modules/seed/seed.module';
import { HealthModule } from './modules/health/health.module';
import { ComplianceSchedulerModule } from './modules/compliance/compliance-scheduler.module';
import { RedisModule } from './modules/redis/redis.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OpsBotModule } from './modules/ops-bot/ops-bot.module';

const ENTITIES = [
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
];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const databaseUrl = (config.get<string>('DATABASE_URL') || '').trim();
        const dbType = (config.get<string>('DB_TYPE') || (databaseUrl ? 'postgres' : 'sqljs')).toLowerCase();
        if (dbType === 'postgres') {
          const isProd = config.get<string>('NODE_ENV') === 'production';
          const syncFlag = config.get<string>('DB_SYNCHRONIZE');
          const useSsl =
            config.get<string>('DB_SSL') === 'true' ||
            /sslmode=require|neon\.tech|supabase\.(co|com)|render\.com/i.test(databaseUrl);
          return {
            type: 'postgres' as const,
            ...(databaseUrl
              ? { url: databaseUrl }
              : {
                  host: config.get<string>('DB_HOST') || 'postgres',
                  port: parseInt(config.get<string>('DB_PORT') || '5432', 10),
                  username: config.get<string>('DB_USER') || 'qms_admin',
                  password: config.get<string>('DB_PASSWORD') || 'qms_secure_2026',
                  database: config.get<string>('DB_NAME') || 'qms_dms',
                }),
            ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
            entities: ENTITIES,
            // 生产环境默认关闭 synchronize，防止表结构变更误删列；需通过迁移脚本或显式 DB_SYNCHRONIZE=true 执行
            synchronize: syncFlag !== undefined ? syncFlag === 'true' : !isProd,
            extra: {
              max: parseInt(config.get<string>('DB_POOL_MAX') || '20', 10),
              idleTimeoutMillis: 30000,
              connectionTimeoutMillis: 10000,
            },
          };
        }

        // 本地零依赖运行模式（sql.js 持久化至本地文件，无需启动 Docker 即可完整运行与自动化验收）
        const dbPath = path.resolve(
          config.get<string>('SQLITE_DB_PATH') || './data/qms-dms.sqlite',
        );
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        return {
          type: 'sqljs' as const,
          location: dbPath,
          autoSave: true,
          entities: ENTITIES,
          synchronize: true,
        };
      },
    }),
    RedisModule,
    AuditModule,
    StorageModule,
    AuthModule,
    UsersModule,
    SettingsModule,
    NotificationsModule,
    MasterDataModule,
    TemplatesModule,
    TrainingsModule,
    ApprovalsModule,
    AiModule,
    FilesModule,
    ReportsModule,
    SeedModule,
    HealthModule,
    ComplianceSchedulerModule,
    OpsBotModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SecurityAndRateLimitMiddleware).forRoutes('*');
  }
}
