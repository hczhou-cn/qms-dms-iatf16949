import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { TrainingsService } from './trainings.service';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { RoleCode, TrainingStatus } from '../../common/enums';

@ApiTags('培训闭环管理')
@ApiBearerAuth()
@Controller('trainings')
export class TrainingsController {
  constructor(private readonly trainingsService: TrainingsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('fileId') fileId?: string,
    @Query('status') status?: TrainingStatus,
    @Query('mineOnly') mineOnly?: string,
    @Query('keyword') keyword?: string,
    @Query('paged') paged?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (paged === 'true') {
      return this.trainingsService.listPaged(user, {
        fileId,
        status,
        mineOnly: mineOnly === 'true',
        keyword,
        page: page ? parseInt(page, 10) : 1,
        pageSize: pageSize ? parseInt(pageSize, 10) : 20,
      });
    }
    return this.trainingsService.list(user, {
      fileId,
      status,
      mineOnly: mineOnly === 'true',
      keyword,
    });
  }

  @Get('export/excel')
  async exportExcel(
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
    @Query('fileId') fileId?: string,
    @Query('status') status?: TrainingStatus,
    @Query('mineOnly') mineOnly?: string,
    @Query('keyword') keyword?: string,
  ) {
    const buf = await this.trainingsService.exportTrainingsExcel(user, {
      fileId,
      status,
      mineOnly: mineOnly === 'true',
      keyword,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(`QMS培训签收闭环记录_${new Date().toISOString().slice(0, 10)}.xlsx`)}`,
    );
    res.send(buf);
  }

  @Get('compliance/:fileId/:versionId')
  compliance(
    @Param('fileId') fileId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.trainingsService.getVersionComplianceStats(fileId, versionId);
  }

  @Post(':id/confirm-read')
  confirmRead(
    @Param('id') id: string,
    @Body() body: { note?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.trainingsService.confirmRead(id, body.note || '', user);
  }

  @Post(':id/submit-exam')
  submitExam(
    @Param('id') id: string,
    @Body() body: { answers: number[] },
    @CurrentUser() user: AuthUser,
  ) {
    return this.trainingsService.submitExam(id, body.answers || [], user);
  }

  @Post('nudge-wecom')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.DEPT_MANAGER,
  )
  nudgeWecom(
    @Body() body: { fileId?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.trainingsService.nudgePendingWecom(body?.fileId, user);
  }
}
