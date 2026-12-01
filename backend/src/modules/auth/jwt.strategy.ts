import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../entities';
import { AuthUser } from '../../common/decorators';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET') || 'qms-dms-secret-change-in-prod',
    });
  }

  async validate(payload: { sub: string; tv?: number }): Promise<AuthUser> {
    const user = await this.userRepo.findOne({ where: { id: payload.sub } });
    if (!user || !user.active) {
      throw new UnauthorizedException('账号不存在或已停用');
    }
    const currentTv = user.tokenVersion ?? 1;
    const tokenTv = payload.tv ?? 1;
    if (tokenTv !== currentTv) {
      throw new UnauthorizedException('当前登录会话已失效（密码已变更或已退出），请重新登录');
    }
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      wecomUserId: user.wecomUserId,
      department: user.department,
      jobTitle: user.jobTitle,
      roles: user.roles,
      authorizedSiteCodes: user.authorizedSiteCodes || null,
      mustChangePassword: Boolean(user.mustChangePassword),
    };
  }
}
