import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY, ROLES_KEY, AuthUser } from '../decorators';
import { RoleCode } from '../enums';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    return super.canActivate(context);
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const user: AuthUser | undefined = req.user;
    if (!user) return false;

    // 合规红线：外审员（AUDITOR，且不兼任管理角色）在全系统强制只读，禁止任何写操作
    const isPureAuditor =
      user.roles.includes(RoleCode.AUDITOR) &&
      !user.roles.includes(RoleCode.ADMIN) &&
      !user.roles.includes(RoleCode.DOC_CONTROLLER);

    if (isPureAuditor && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      throw new ForbiddenException(
        '合规红线：外审员账号全局只读，禁止执行任何修改或审批操作',
      );
    }

    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const hasRole = requiredRoles.some((role) => user.roles.includes(role));
    if (!hasRole) {
      throw new ForbiddenException(
        `权限不足：当前角色 [${user.roles.join(',')}] 无法执行此操作`,
      );
    }
    return true;
  }
}
