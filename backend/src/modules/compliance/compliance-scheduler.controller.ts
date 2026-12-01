import { Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ComplianceSchedulerService } from './compliance-scheduler.service';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { RoleCode } from '../../common/enums';

@ApiTags('定时合规巡检与主动预警引擎')
@ApiBearerAuth()
@Controller('compliance')
export class ComplianceSchedulerController {
  constructor(private readonly complianceService: ComplianceSchedulerService) {}

  @Get('latest-report')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.AUDITOR,
  )
  getLatestReport() {
    return this.complianceService.getLatestReport();
  }

  @Post('run-scan')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  runScanNow(@CurrentUser() user: AuthUser) {
    return this.complianceService.runComplianceScan('MANUAL', user, true);
  }
}
