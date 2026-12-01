import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { RoleCode } from '../../common/enums';
import {
  CreateRoleDto,
  CreateUserDto,
  HandoverUserDto,
  UpdateRoleDto,
  UpdateUserDto,
  UpdateUserRolesDto,
} from './dto/user.dto';

@ApiTags('用户、角色设定与企微组织同步')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  listUsers() {
    return this.usersService.listUsers();
  }

  @Post()
  @Roles(RoleCode.ADMIN)
  createUser(@Body() body: CreateUserDto, @CurrentUser() user: AuthUser) {
    return this.usersService.createUser(body, user);
  }

  @Patch(':id')
  @Roles(RoleCode.ADMIN)
  updateUser(
    @Param('id') id: string,
    @Body() body: UpdateUserDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.updateUser(id, body, user);
  }

  @Get('roles')
  listRoles() {
    return this.usersService.listRoles();
  }

  @Post('roles')
  @Roles(RoleCode.ADMIN)
  createRole(@Body() body: CreateRoleDto, @CurrentUser() user: AuthUser) {
    return this.usersService.createRole(body, user);
  }

  @Patch('roles/:code')
  @Roles(RoleCode.ADMIN)
  updateRole(
    @Param('code') code: string,
    @Body() body: UpdateRoleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.updateRole(code, body, user);
  }

  @Get('departments')
  listDepartments() {
    return this.usersService.listDepartments();
  }

  @Patch(':id/roles')
  @Roles(RoleCode.ADMIN)
  updateRoles(
    @Param('id') id: string,
    @Body() body: UpdateUserRolesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.updateUserRoles(id, body.roles, user);
  }

  @Post('sync-wecom')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER)
  syncWecom(@CurrentUser() user: AuthUser) {
    return this.usersService.syncFromWecom(user);
  }

  @Get(':id/handover-summary')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  handoverSummary(@Param('id') id: string) {
    return this.usersService.getHandoverSummary(id);
  }

  @Post(':id/handover')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  handover(
    @Param('id') id: string,
    @Body() body: HandoverUserDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.handoverUserAssets(id, body, user);
  }
}
