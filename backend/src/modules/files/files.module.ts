import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileVersion, QmsFile, Template, User } from '../../entities';
import { FilesService } from './files.service';
import { FilesExportService } from './files-export.service';
import { FilesLifecycleService } from './files-lifecycle.service';
import { FilesController } from './files.controller';
import { TemplatesModule } from '../templates/templates.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { TrainingsModule } from '../trainings/trainings.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([QmsFile, FileVersion, Template, User]),
    TemplatesModule,
    ApprovalsModule,
    TrainingsModule,
  ],
  controllers: [FilesController],
  providers: [FilesService, FilesExportService, FilesLifecycleService],
  exports: [FilesService, FilesExportService, FilesLifecycleService],
})
export class FilesModule {}
