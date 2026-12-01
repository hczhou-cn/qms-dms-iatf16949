import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  QmsFile,
  QmsOrganization,
  QmsProcess,
  QmsSite,
  SystemSetting,
  User,
} from '../../entities';
import { MasterDataService } from './master-data.service';
import { MasterDataController } from './master-data.controller';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      QmsProcess,
      QmsSite,
      QmsOrganization,
      QmsFile,
      User,
      SystemSetting,
    ]),
  ],
  controllers: [MasterDataController],
  providers: [MasterDataService],
  exports: [MasterDataService],
})
export class MasterDataModule {}
