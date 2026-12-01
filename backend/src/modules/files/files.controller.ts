import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { FilesService } from './files.service';
import { CurrentUser, Public, Roles, AuthUser } from '../../common/decorators';
import { FileCategory, FileStatus, RoleCode } from '../../common/enums';
import { createMulterOptions, validateUploadedFile } from '../../common/utils/upload-security.util';
import {
  AttachedFormInputDto,
  CreateFileDto,
  MakeEffectiveDto,
  ObsoleteFileDto,
  PreviewCodeDto,
  ReviewConfirmDto,
  ReviseFileDto,
  SubmitReviewDto,
  UpdateDraftDto,
} from './dto/file.dto';

@ApiTags('受控台账与版本全生命周期')
@ApiBearerAuth()
@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('keyword') keyword?: string,
    @Query('category') category?: FileCategory,
    @Query('status') status?: FileStatus,
    @Query('department') department?: string,
    @Query('reviewAlert') reviewAlert?: 'OVERDUE' | 'DUE_SOON',
    @Query('processCode') processCode?: string,
    @Query('siteCode') siteCode?: string,
    @Query('tier') tier?: string,
    @Query('paged') paged?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const query = {
      keyword,
      category,
      status,
      department,
      reviewAlert,
      processCode,
      siteCode,
      tier,
    };
    if (paged === 'true') {
      return this.filesService.listPaged(user, {
        ...query,
        page: page ? parseInt(page, 10) : 1,
        pageSize: pageSize ? parseInt(pageSize, 10) : 20,
      });
    }
    return this.filesService.list(user, query);
  }

  @Get('export/excel')
  async exportLedgerExcel(
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
    @Query('keyword') keyword?: string,
    @Query('category') category?: FileCategory,
    @Query('status') status?: FileStatus,
    @Query('department') department?: string,
    @Query('reviewAlert') reviewAlert?: 'OVERDUE' | 'DUE_SOON',
    @Query('processCode') processCode?: string,
    @Query('siteCode') siteCode?: string,
    @Query('tier') tier?: string,
  ) {
    const buf = await this.filesService.exportLedgerExcel(user, {
      keyword,
      category,
      status,
      department,
      reviewAlert,
      processCode,
      siteCode,
      tier,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(`QMS受控文件台账_${new Date().toISOString().slice(0, 10)}.xlsx`)}`,
    );
    res.send(buf);
  }

  @Get('meta/architecture')
  architecture(
    @CurrentUser() user: AuthUser,
    @Query('siteCode') siteCode?: string,
  ) {
    return this.filesService.getArchitectureMeta(user, siteCode || 'ALL');
  }

  @Post('code/preview')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  previewCode(@Body() body: PreviewCodeDto) {
    return this.filesService.previewFiveSegmentCode(body);
  }

  @Post(':id/cascade-task')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  createCascadeTask(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.filesService.createCascadeTask(id, user);
  }

  @Public()
  @Get('scan/:docNumber')
  scanByDocNumber(@Param('docNumber') docNumber: string) {
    return this.filesService.scanControlledQr(docNumber);
  }

  @Get(':id')
  getDetail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.filesService.getDetail(id, user);
  }

  @Post()
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  create(@Body() dto: CreateFileDto, @CurrentUser() user: AuthUser) {
    return this.filesService.create(dto, user);
  }

  @Post(':id/attached-forms')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  createAttachedForm(
    @Param('id') parentFileId: string,
    @Body() dto: AttachedFormInputDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.createAttachedForm(parentFileId, dto, user);
  }

  @Patch(':id/versions/:versionId')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  updateDraft(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Body() dto: UpdateDraftDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.updateDraftVersion(id, versionId, dto, user);
  }

  @Post(':id/versions/:versionId/upload')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  @UseInterceptors(FileInterceptor('file', createMulterOptions('document')))
  uploadAttachment(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthUser,
  ) {
    validateUploadedFile(file, 'document');
    return this.filesService.uploadVersionAttachment(id, versionId, file, user);
  }

  @Post(':id/versions/:versionId/upload-image')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  @UseInterceptors(FileInterceptor('file', createMulterOptions('image')))
  uploadInlineImage(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthUser,
  ) {
    validateUploadedFile(file, 'image');
    return this.filesService.uploadInlineImage(id, versionId, file, user);
  }

  @Post(':id/versions/:versionId/import-docx')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  @UseInterceptors(FileInterceptor('file', createMulterOptions('document')))
  importDocxIntoDraft(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthUser,
  ) {
    validateUploadedFile(file, 'document');
    return this.filesService.importDocxIntoDraft(id, versionId, file, user);
  }

  @Public()
  @Get('media/*key')
  async getInlineMedia(@Param('key') key: string | string[], @Res() res: Response) {
    const rawKey = Array.isArray(key) ? key.join('/') : key;
    const obj = await this.filesService.getInlineMedia(rawKey);
    res.setHeader('Content-Type', obj.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(obj.buffer);
  }

  @Get(':id/versions/:versionId/export-docx')
  async exportVersionDocx(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const obj = await this.filesService.exportVersionAsDocx(id, versionId, user);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(obj.fileName)}`,
    );
    res.send(obj.buffer);
  }

  @Get(':id/versions/:versionId/preview')
  preview(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.getVersionPreview(id, versionId, user);
  }

  @Get(':id/versions/:versionId/download')
  async download(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const obj = await this.filesService.downloadVersionAttachment(id, versionId, user, 'download');
    res.setHeader('Content-Type', obj.mimeType);
    res.setHeader('X-QMS-Watermarked', obj.watermarked ? 'true' : 'false');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(obj.fileName)}`,
    );
    res.send(obj.buffer);
  }

  @Get(':id/versions/:versionId/stream')
  async streamInline(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const obj = await this.filesService.downloadVersionAttachment(id, versionId, user, 'stream');
    res.setHeader('Content-Type', obj.mimeType);
    res.setHeader('X-QMS-Watermarked', obj.watermarked ? 'true' : 'false');
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(obj.fileName)}`,
    );
    res.send(obj.buffer);
  }

  @Post(':id/versions/:versionId/format-check')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  checkFormat(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.checkVersionFormat(id, versionId, user);
  }

  @Post(':id/versions/:versionId/submit-review')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  submitReview(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Body() dto: SubmitReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.submitForReview(id, versionId, dto, user);
  }

  @Post(':id/versions/:versionId/effective')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  makeEffective(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Body() dto: MakeEffectiveDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.makeEffective(id, versionId, dto, user);
  }

  @Post(':id/revise')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  revise(@Param('id') id: string, @Body() dto: ReviseFileDto, @CurrentUser() user: AuthUser) {
    return this.filesService.createRevisionDraft(id, dto, user);
  }

  @Post(':id/review-confirm')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  confirmReview(
    @Param('id') id: string,
    @Body() dto: ReviewConfirmDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.confirmAnnualReview(id, dto, user);
  }

  @Post(':id/nudge-review')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  nudgeReview(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.filesService.nudgeReviewWecom(id, user);
  }

  @Post(':id/obsolete')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  obsolete(
    @Param('id') id: string,
    @Body() body: ObsoleteFileDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.obsoleteFile(id, body.reason || '', user);
  }

  @Delete(':id')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  deleteDraftFile(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.filesService.deleteDraft(id, undefined, user);
  }

  @Delete(':id/versions/:versionId')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  deleteDraftVersion(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.deleteDraft(id, versionId, user);
  }

  @Get(':id/compare')
  compare(
    @Param('id') id: string,
    @Query('oldVersionId') oldVersionId: string,
    @Query('newVersionId') newVersionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.compareVersions(id, oldVersionId, newVersionId, user);
  }
}
