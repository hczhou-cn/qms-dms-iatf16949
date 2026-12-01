import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuditService } from './audit.service';
import { Roles } from '../../common/decorators';
import { RoleCode } from '../../common/enums';

@ApiTags('审计追踪 (Append-Only)')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.AUDITOR,
  )
  list(
    @Query('docNumber') docNumber?: string,
    @Query('targetId') targetId?: string,
    @Query('action') action?: string,
    @Query('operatorName') operatorName?: string,
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('paged') paged?: string,
  ) {
    return this.auditService.query({
      docNumber,
      targetId,
      action,
      operatorName,
      limit: limit ? parseInt(limit, 10) : 200,
      page: page ? parseInt(page, 10) : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) : 30,
      paged: paged === 'true',
    });
  }

  @Get('verify-chain')
  @Roles(
    RoleCode.ADMIN,
    RoleCode.DOC_CONTROLLER,
    RoleCode.QUALITY_MANAGER,
    RoleCode.AUDITOR,
  )
  verifyChain(@Query('full') full?: string) {
    return this.auditService.verifyChain(full === 'true');
  }
}
