import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AiRecord,
  Approval,
  FileVersion,
  QmsFile,
  Role,
  Template,
  Training,
  User,
} from '../../entities';
import { SeedService } from './seed.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Role,
      User,
      Template,
      QmsFile,
      FileVersion,
      Approval,
      Training,
      AiRecord,
    ]),
  ],
  providers: [SeedService],
})
export class SeedModule {}
