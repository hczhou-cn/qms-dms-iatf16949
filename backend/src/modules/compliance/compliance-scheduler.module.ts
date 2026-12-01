import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Approval, FileVersion, QmsFile, Training } from '../../entities';
import { ComplianceSchedulerService } from './compliance-scheduler.service';
import { ComplianceSchedulerController } from './compliance-scheduler.controller';

@Module({
  imports: [TypeOrmModule.forFeature([QmsFile, FileVersion, Training, Approval])],
  controllers: [ComplianceSchedulerController],
  providers: [ComplianceSchedulerService],
  exports: [ComplianceSchedulerService],
})
export class ComplianceSchedulerModule {}
