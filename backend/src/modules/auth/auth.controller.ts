import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { CurrentUser, Public, AuthUser } from '../../common/decorators';
import { ChangePasswordDto, LoginDto, WecomCallbackDto } from './dto/auth.dto';

@ApiTags('认证与企微扫码登录')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() body: LoginDto, @Req() req: any) {
    return this.authService.login(body.username, body.password, req.ip);
  }

  @ApiBearerAuth()
  @Post('change-password')
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: ChangePasswordDto,
    @Req() req: any,
  ) {
    return this.authService.changePassword(
      user.id,
      body.oldPassword,
      body.newPassword,
      req.ip,
    );
  }

  @ApiBearerAuth()
  @Post('logout')
  logout(@CurrentUser() user: AuthUser, @Req() req: any) {
    return this.authService.logout(user.id, req.ip);
  }

  @Public()
  @Get('wecom/qr-config')
  wecomQrConfig() {
    return this.authService.getWecomQrConfig();
  }

  @Public()
  @Post('wecom/callback')
  wecomCallback(@Body() body: WecomCallbackDto, @Req() req: any) {
    return this.authService.wecomCallback(
      body.code || 'demo_code',
      body.mockWecomUserId,
      req.ip,
    );
  }

  @Public()
  @Get('demo-accounts')
  demoAccounts() {
    return this.authService.getDemoAccounts();
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
