import { Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, AuthUser } from '../../common/decorators';
import { RoleCode } from '../../common/enums';
import { NotificationsService } from './notifications.service';

@ApiTags('企业微信与多通道主动消息推送')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('recent')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER)
  recent() {
    return this.notificationsService.getRecentDispatches();
  }

  @Post('test')
  @Roles(RoleCode.ADMIN, RoleCode.DOC_CONTROLLER)
  testConnectivity(@CurrentUser() user: AuthUser) {
    return this.notificationsService.sendTestAlert(user);
  }
}
