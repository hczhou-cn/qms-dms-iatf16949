import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  OpsTicket,
  QmsOrganization,
  QmsProcess,
  QmsSite,
  User,
} from '../../entities';
import { UsersModule } from '../users/users.module';
import { MasterDataModule } from '../master-data/master-data.module';
import { SettingsModule } from '../settings/settings.module';
import { ComplianceSchedulerModule } from '../compliance/compliance-scheduler.module';
import { OpsBotService } from './ops-bot.service';
import { OpsBotController } from './ops-bot.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([OpsTicket, User, QmsSite, QmsOrganization, QmsProcess]),
    UsersModule,
    MasterDataModule,
    SettingsModule,
    ComplianceSchedulerModule,
  ],
  controllers: [OpsBotController],
  providers: [OpsBotService],
  exports: [OpsBotService],
})
export class OpsBotModule {}
