import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Approval, FileVersion, QmsFile, User } from '../../entities';
import { ApprovalsService } from './approvals.service';
import { ApprovalsController } from './approvals.controller';
import { TrainingsModule } from '../trainings/trainings.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Approval, QmsFile, FileVersion, User]),
    TrainingsModule,
  ],
  controllers: [ApprovalsController],
  providers: [ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}
