import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AiRecord,
  FileVersion,
  QmsFile,
  QmsOrganization,
  QmsProcess,
  QmsSite,
  Template,
} from '../../entities';
import { AiService } from './ai.service';
import { AiLlmRouterService } from './ai-llm-router.service';
import { AiDocumentToolsService } from './ai-document-tools.service';
import { AiController } from './ai.controller';
import { TemplatesModule } from '../templates/templates.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AiRecord,
      QmsFile,
      FileVersion,
      Template,
      QmsProcess,
      QmsOrganization,
      QmsSite,
    ]),
    TemplatesModule,
  ],
  controllers: [AiController],
  providers: [AiLlmRouterService, AiDocumentToolsService, AiService],
  exports: [AiLlmRouterService, AiDocumentToolsService, AiService],
})
export class AiModule {}
