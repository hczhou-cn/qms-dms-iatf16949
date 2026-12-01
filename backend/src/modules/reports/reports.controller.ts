import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { ReportsService } from './reports.service';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { RoleCode } from '../../common/enums';

@ApiTags('可视化报表多视图与外审证据包')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard')
  dashboard(
    @Query('view') view: string,
    @CurrentUser() user: AuthUser,
  ) {
    const defaultView = user.roles.includes(RoleCode.AUDITOR)
      ? 'auditor'
      : user.roles.includes(RoleCode.ADMIN)
        ? 'admin'
        : user.roles.includes(RoleCode.QUALITY_MANAGER) ||
            user.roles.includes(RoleCode.DOC_CONTROLLER)
          ? 'quality_manager'
          : user.roles.includes(RoleCode.DEPT_MANAGER)
            ? 'dept_manager'
            : 'employee';

    // 普通员工强制限定在 employee 视图
    const isEmployeeOnly =
      user.roles.length === 1 && user.roles[0] === RoleCode.EMPLOYEE;
    const effectiveView = isEmployeeOnly ? 'employee' : view || defaultView;

    return this.reportsService.getDashboard(effectiveView, user);
  }

  /**
   * 外审视图一键导出外审证据包 (ZIP)
   * 采用 GET 方法以便严格只读的 AUDITOR 角色也可合规一键取证
   */
  @Get('evidence-package')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.AUDITOR,
  )
  async exportEvidencePackage(
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const zipBuffer = await this.reportsService.buildEvidencePackageZip(user);
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const fileName = encodeURIComponent(`QMS外审证据包_${dateStr}.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${fileName}`);
    res.send(zipBuffer);
  }
}
