import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from '../../entities';
import { AuditService } from '../audit/audit.service';
import { RedisService } from '../redis/redis.service';
import { AuditAction } from '../../common/enums';
import { isDemoLoginEnabled } from '../../common/utils/prod-config.guard';

interface LoginFailureState {
  count: number;
  lockedUntil: number;
}

const PASSWORD_COMPLEXITY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,64}$/;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
    private readonly redisService: RedisService,
  ) {}

  private isDemoAllowed(): boolean {
    return isDemoLoginEnabled();
  }

  private failureKey(username: string): string {
    return `auth:fail:${String(username || '').trim().toLowerCase()}`;
  }

  async login(username: string, password: string, ip?: string) {
    const failKey = this.failureKey(username);
    const now = Date.now();
    const rec = await this.redisService.getJson<LoginFailureState>(failKey);
    if (rec && rec.lockedUntil > now) {
      const remainMin = Math.ceil((rec.lockedUntil - now) / 60000);
      throw new UnauthorizedException(
        `账号因连续密码错误已临时锁定，请 ${remainMin} 分钟后重试或联系系统管理员`,
      );
    }

    const user = await this.userRepo.findOne({ where: { username } });
    if (!user || !user.active) {
      throw new UnauthorizedException('用户名或密码错误');
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      const nextCount = (rec && rec.lockedUntil <= now ? 0 : rec?.count || 0) + 1;
      const lockedUntil = nextCount >= 5 ? now + 15 * 60 * 1000 : 0;
      await this.redisService.setJson(failKey, { count: nextCount, lockedUntil }, 15 * 60);
      if (lockedUntil > 0) {
        await this.auditService.append({
          operatorId: user.id,
          operatorName: user.displayName,
          operatorRoles: user.roles,
          action: AuditAction.SECURITY_ACCESS_DENIED,
          targetType: 'AUTH',
          targetId: user.id,
          ipAddress: ip,
          afterSummary: { reason: '连续 5 次密码错误触发 15 分钟防爆破锁定', username },
        });
        throw new UnauthorizedException('密码连续错误 5 次，账号已锁定 15 分钟');
      }
      throw new UnauthorizedException(`用户名或密码错误（剩余 ${5 - nextCount} 次尝试机会）`);
    }

    await this.redisService.del(failKey);
    return this.issueToken(user, 'PASSWORD', ip);
  }

  /**
   * 员工自助修改密码（校验复杂度 + 自增 tokenVersion 立即吊销其它终端会话 + 审计留痕）
   */
  async changePassword(
    userId: string,
    oldPassword: string,
    newPassword: string,
    ip?: string,
  ) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user || !user.active) {
      throw new UnauthorizedException('账号不存在或已停用');
    }

    const oldOk = await bcrypt.compare(oldPassword || '', user.passwordHash);
    if (!oldOk) {
      throw new BadRequestException('原密码验证失败，请重新输入');
    }

    if (!PASSWORD_COMPLEXITY_REGEX.test(newPassword || '')) {
      throw new BadRequestException(
        '新密码不符合企业安全策略：须为 8~64 位，且同时包含大写字母、小写字母与数字',
      );
    }

    if (oldPassword === newPassword) {
      throw new BadRequestException('新密码不能与当前密码相同');
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.tokenVersion = (user.tokenVersion ?? 1) + 1;
    user.mustChangePassword = false;
    await this.userRepo.save(user);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.USER_PASSWORD_CHANGED,
      targetType: 'USER',
      targetId: user.id,
      ipAddress: ip,
      afterSummary: {
        tokenVersion: user.tokenVersion,
        note: '用户自助修改密码，旧会话令牌已即时吊销',
      },
    });

    const refreshed = await this.issueToken(user, 'PASSWORD_CHANGE_REFRESH', ip);
    return {
      message: '密码修改成功，其它终端历史会话已自动失效',
      ...refreshed,
    };
  }

  /**
   * 服务端主动退出登录（自增 tokenVersion，立即吊销当前 JWT）
   */
  async logout(userId: string, ip?: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) return { ok: true };

    user.tokenVersion = (user.tokenVersion ?? 1) + 1;
    await this.userRepo.save(user);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.USER_LOGOUT,
      targetType: 'USER',
      targetId: user.id,
      ipAddress: ip,
      afterSummary: { tokenVersion: user.tokenVersion },
    });

    return { ok: true, message: '已安全退出登录，令牌已吊销' };
  }

  async wecomCallback(code: string, mockWecomUserId?: string, ip?: string) {
    const corpId = this.config.get<string>('WECOM_CORP_ID');
    const corpSecret = this.config.get<string>('WECOM_CORP_SECRET');
    const demoAllowed = this.isDemoAllowed();

    // 生产红线：严禁在生产环境或禁用演示登录时接受客户端传入的 mockWecomUserId
    if (!demoAllowed && mockWecomUserId) {
      throw new ForbiddenException('生产环境安全策略拦截：已禁止模拟企微身份登录');
    }

    let wecomUserId = demoAllowed ? mockWecomUserId : undefined;

    // 当企业配置了真实企业微信参数时，直接调用企微开放接口换取 UserId
    if (corpId && corpSecret && code && !wecomUserId) {
      try {
        const tokenRes = await fetch(
          `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(corpId)}&corpsecret=${encodeURIComponent(corpSecret)}`,
        );
        const tokenData: any = await tokenRes.json();
        if (tokenData.access_token) {
          const userRes = await fetch(
            `https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo?access_token=${encodeURIComponent(tokenData.access_token)}&code=${encodeURIComponent(code)}`,
          );
          const userData: any = await userRes.json();
          wecomUserId = userData.userid || userData.UserId;
        }
      } catch {
        throw new UnauthorizedException('企业微信扫码认证失败，请检查企微接口连通性');
      }
    }

    if (!wecomUserId) {
      if (!demoAllowed) {
        throw new UnauthorizedException(
          '企业微信扫码认证未通过或未配置企微凭据（生产环境已关闭免密演示模式）',
        );
      }
      // 仅本地开发演示模式允许回退默认文控员
      wecomUserId = 'wx_dcc_li';
    }

    const user = await this.userRepo.findOne({ where: { wecomUserId } });
    if (!user || !user.active) {
      throw new UnauthorizedException(
        `企微账号 [${wecomUserId}] 尚未同步至文控系统或已停用，请联系管理员同步企微组织架构`,
      );
    }

    return this.issueToken(user, 'WECOM_QR', ip);
  }

  getWecomQrConfig() {
    const corpId = this.config.get<string>('WECOM_CORP_ID') || '';
    const agentId = this.config.get<string>('WECOM_AGENT_ID') || '';
    const redirectUri =
      this.config.get<string>('WECOM_REDIRECT_URI') ||
      'http://localhost:5173/login?source=wecom';
    const configured = Boolean(corpId && agentId);

    const qrUrl = configured
      ? `https://login.work.weixin.qq.com/wwlogin/sso/login?login_type=CorpApp&appid=${encodeURIComponent(corpId)}&agentid=${encodeURIComponent(agentId)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=QMS_DMS`
      : null;

    return {
      configured,
      corpId: configured ? corpId : 'DEMO_CORP_NOT_CONFIGURED',
      agentId: configured ? agentId : '1000001',
      redirectUri,
      qrUrl,
      allowDemoQuickLogin: this.isDemoAllowed(),
    };
  }

  async getDemoAccounts() {
    // 生产红线：严禁在生产环境对外暴露全员账号与组织目录
    if (!this.isDemoAllowed()) {
      throw new ForbiddenException('生产环境安全策略拦截：演示账号列表接口已关闭');
    }

    const users = await this.userRepo.find({
      where: { active: true },
      order: { username: 'ASC' },
    });
    return users.map((u) => ({
      username: u.username,
      displayName: u.displayName,
      wecomUserId: u.wecomUserId,
      department: u.department,
      jobTitle: u.jobTitle,
      roles: u.roles,
    }));
  }

  private async issueToken(user: User, loginMethod: string, ip?: string) {
    const accessToken = this.jwtService.sign({
      sub: user.id,
      username: user.username,
      roles: user.roles,
      tv: user.tokenVersion ?? 1,
    });

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.USER_LOGIN,
      targetType: 'USER',
      targetId: user.id,
      afterSummary: { loginMethod, department: user.department },
      ipAddress: ip,
    });

    return {
      accessToken,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        wecomUserId: user.wecomUserId,
        department: user.department,
        jobTitle: user.jobTitle,
        roles: user.roles,
        authorizedSiteCodes: user.authorizedSiteCodes || null,
        mustChangePassword: Boolean(user.mustChangePassword),
      },
    };
  }
}
