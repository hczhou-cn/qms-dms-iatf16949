import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AiRecord,
  Approval,
  AuditLog,
  FileVersion,
  QmsFile,
  Role,
  Template,
  Training,
  User,
} from '../../entities';
import { ReportsService } from './reports.service';
import { ReportsController } from './reports.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      QmsFile,
      FileVersion,
      Approval,
      Training,
      AuditLog,
      AiRecord,
      User,
      Role,
      Template,
    ]),
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
