import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MasterDataService } from './master-data.service';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { RoleCode } from '../../common/enums';

@ApiTags('主数据管理（过程 COP/SP/MP · 厂区分布 · 组织架构）')
@ApiBearerAuth()
@Controller('master-data')
export class MasterDataController {
  constructor(private readonly mdService: MasterDataService) {}

  @Get('processes')
  listProcesses(
    @Query('all') all?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.mdService.listProcesses(
      all === 'true' || includeInactive === 'true',
    );
  }

  @Post('processes')
  @Roles(RoleCode.ADMIN)
  createProcess(@Body() body: any, @CurrentUser() user: AuthUser) {
    return this.mdService.createProcess(body, user);
  }

  @Patch('processes/:code')
  @Roles(RoleCode.ADMIN)
  updateProcess(
    @Param('code') code: string,
    @Body() body: any,
    @CurrentUser() user: AuthUser,
  ) {
    return this.mdService.updateProcess(code, body, user);
  }

  @Delete('processes/:code')
  @Roles(RoleCode.ADMIN)
  deleteProcess(@Param('code') code: string, @CurrentUser() user: AuthUser) {
    return this.mdService.deleteProcess(code, user);
  }

  @Get('sites')
  listSites(
    @Query('all') all?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.mdService.listSites(
      all === 'true' || includeInactive === 'true',
    );
  }

  @Post('sites')
  @Roles(RoleCode.ADMIN)
  createSite(@Body() body: any, @CurrentUser() user: AuthUser) {
    return this.mdService.createSite(body, user);
  }

  @Patch('sites/:code')
  @Roles(RoleCode.ADMIN)
  updateSite(
    @Param('code') code: string,
    @Body() body: any,
    @CurrentUser() user: AuthUser,
  ) {
    return this.mdService.updateSite(code, body, user);
  }

  @Delete('sites/:code')
  @Roles(RoleCode.ADMIN)
  deleteSite(@Param('code') code: string, @CurrentUser() user: AuthUser) {
    return this.mdService.deleteSite(code, user);
  }

  @Get('organizations')
  listOrganizations(
    @Query('all') all?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.mdService.listOrganizations(
      all === 'true' || includeInactive === 'true',
    );
  }

  @Post('organizations')
  @Roles(RoleCode.ADMIN)
  createOrganization(@Body() body: any, @CurrentUser() user: AuthUser) {
    return this.mdService.createOrganization(body, user);
  }

  @Patch('organizations/:code')
  @Roles(RoleCode.ADMIN)
  updateOrganization(
    @Param('code') code: string,
    @Body() body: any,
    @CurrentUser() user: AuthUser,
  ) {
    return this.mdService.updateOrganization(code, body, user);
  }

  @Delete('organizations/:code')
  @Roles(RoleCode.ADMIN)
  deleteOrganization(@Param('code') code: string, @CurrentUser() user: AuthUser) {
    return this.mdService.deleteOrganization(code, user);
  }
}
