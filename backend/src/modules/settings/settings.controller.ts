import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { SettingsService } from './settings.service';
import { CurrentUser, Public, Roles, AuthUser } from '../../common/decorators';
import { RoleCode } from '../../common/enums';
import { PreviewStampPngDto, UpdateStampConfigDto } from './dto/stamp.dto';

@ApiTags('系统基本参数与受控印章设定')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Public()
  @Get('public')
  getPublic() {
    return this.settingsService.getPublicConfig();
  }

  @Get('stamp')
  getStampConfig() {
    return this.settingsService.getStampConfig();
  }

  @Put('stamp')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER)
  updateStampConfig(
    @Body() dto: UpdateStampConfigDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.settingsService.updateStampConfig(dto, user);
  }

  @Post('stamp/reset')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER)
  resetStampConfig(@CurrentUser() user: AuthUser) {
    return this.settingsService.resetStampConfig(user);
  }

  @Post('stamp/preview-png')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER)
  async previewStampPng(
    @Body() dto: PreviewStampPngDto,
    @Res() res: Response,
  ) {
    const pngBuffer = await this.settingsService.renderPreviewPng(dto);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(pngBuffer);
  }

  @Post('stamp/image/:kind')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }),
  )
  uploadStampImage(
    @Param('kind') kind: 'effective' | 'obsolete',
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthUser,
  ) {
    return this.settingsService.uploadStampImage(kind, file, user);
  }

  @Delete('stamp/image/:kind')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER)
  clearStampImage(
    @Param('kind') kind: 'effective' | 'obsolete',
    @CurrentUser() user: AuthUser,
  ) {
    return this.settingsService.clearStampImage(kind, user);
  }

  @Public()
  @Get('stamp/image/*key')
  async serveStampImage(@Param('key') rawKey: string | string[], @Res() res: Response) {
    const key = Array.isArray(rawKey) ? rawKey.join('/') : rawKey;
    const { buffer, mimeType } = await this.settingsService.getStampImage(key);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buffer);
  }

  @Get()
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.AUDITOR,
  )
  listAll() {
    return this.settingsService.listAll();
  }

  @Put()
  @Roles(RoleCode.ADMIN)
  batchUpdate(
    @Body() body: { items: { key: string; value: string | number | boolean }[] },
    @CurrentUser() user: AuthUser,
  ) {
    return this.settingsService.batchUpdate(body.items || [], user);
  }
}
