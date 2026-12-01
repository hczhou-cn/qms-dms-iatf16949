import { Body, Controller, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { TemplatesService } from './templates.service';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { FileCategory, RoleCode } from '../../common/enums';

@ApiTags('受控模板管理')
@ApiBearerAuth()
@Controller('templates')
export class TemplatesController {
  constructor(private readonly templatesService: TemplatesService) {}

  @Get()
  list(@Query('category') category?: FileCategory) {
    return this.templatesService.list(category);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.templatesService.findOne(id);
  }

  @Get(':id/download-docx')
  async downloadDocx(
    @Param('id') id: string,
    @Query('docNumber') docNumber: string,
    @Query('title') title: string,
    @Query('versionNo') versionNo: string,
    @Query('department') department: string,
    @Res() res: Response,
  ) {
    const tpl = await this.templatesService.findOne(id);
    const buffer = await this.templatesService.generateDocxBuffer(tpl, {
      docNumber,
      title,
      versionNo,
      department,
    });
    const fileName = encodeURIComponent(`${tpl.code}_${tpl.name}.docx`);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${fileName}`);
    res.send(buffer);
  }

  @Post()
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  create(@Body() dto: any, @CurrentUser() user: AuthUser) {
    return this.templatesService.create(dto, user);
  }

  @Patch(':id')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  update(@Param('id') id: string, @Body() dto: any, @CurrentUser() user: AuthUser) {
    return this.templatesService.update(id, dto, user);
  }
}
