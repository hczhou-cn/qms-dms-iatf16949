import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AiService } from './ai.service';
import { PolishClauseDto } from './dto/polish-clause.dto';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { ConfidentialityLevel, RoleCode } from '../../common/enums';
import {
  createMulterOptions,
  validateUploadedFile,
} from '../../common/utils/upload-security.util';

@ApiTags('AI 辅助建议（密级隔离 + 建议档存档）')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Get('records')
  listRecords(@Query('fileId') fileId?: string) {
    return this.aiService.listRecords(fileId);
  }

  @Get('qa')
  askQa(
    @Query('q') q: string,
    @Query('siteCode') siteCode: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.answerQmsQuestion(q, siteCode, user);
  }

  @Get('cross-references/health')
  crossRefHealth(@CurrentUser() user: AuthUser) {
    return this.aiService.getCrossReferenceHealth(user);
  }

  @Get('cross-references/file/:fileId')
  fileCrossReferences(
    @Param('fileId') fileId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.getFileCrossReferences(fileId, user);
  }

  @Post('pre-audit')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  preAudit(
    @Body() body: { fileId: string; versionId: string; draftText?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.preAuditDraft(
      body.fileId,
      body.versionId,
      body.draftText,
      user,
    );
  }

  @Post('polish-clause')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  polishClause(@Body() dto: PolishClauseDto, @CurrentUser() user: AuthUser) {
    return this.aiService.polishClause(dto, user);
  }

  @Post('smart-ingest/parse')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  @UseInterceptors(FileInterceptor('file', createMulterOptions('document')))
  smartIngestParse(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { siteCode?: string; confidentialityLevel?: ConfidentialityLevel },
    @CurrentUser() user: AuthUser,
  ) {
    validateUploadedFile(file, 'document');
    return this.aiService.parseSmartIngestDocument(
      file,
      {
        siteCode: body?.siteCode,
        confidentialityLevel: body?.confidentialityLevel,
      },
      user,
    );
  }

  @Post('smart-ingest/parse-batch')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  @UseInterceptors(
    FilesInterceptor('files', 20, {
      limits: { fileSize: 50 * 1024 * 1024, files: 20 },
    }),
  )
  smartIngestParseBatch(
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: { siteCode?: string; confidentialityLevel?: ConfidentialityLevel },
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.parseSmartIngestBatch(
      files || [],
      {
        siteCode: body?.siteCode,
        confidentialityLevel: body?.confidentialityLevel,
      },
      user,
    );
  }

  @Post('test-connection')
  @Roles(RoleCode.ADMIN)
  testConnection(
    @Body()
    body: {
      apiBaseUrl?: string;
      apiKey?: string;
      model?: string;
      ollamaUrl?: string;
      ollamaModel?: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.testConnection(user, body);
  }

  @Post('diff-impact')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  diffImpact(
    @Body() body: { fileId: string; oldVersionId: string; newVersionId: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.analyzeDiffImpact(
      body.fileId,
      body.oldVersionId,
      body.newVersionId,
      user,
    );
  }

  @Post('format-check')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  formatCheck(
    @Body() body: { fileId: string; versionId: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.suggestFormatFix(body.fileId, body.versionId, user);
  }

  @Post('duplicate-conflict')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  duplicateConflict(
    @Body() body: { fileId: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.detectDuplicateOrConflict(body.fileId, user);
  }

  @Post('records/:id/confirm')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  confirm(
    @Param('id') id: string,
    @Body()
    body: {
      humanModifiedSummary?: string;
      applyToDraft?: boolean;
      decisionNote?: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.aiService.confirmSuggestion(id, body, user);
  }
}
