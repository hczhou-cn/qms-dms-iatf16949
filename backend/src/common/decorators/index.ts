import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { RoleCode } from '../enums';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: RoleCode[]) => SetMetadata(ROLES_KEY, roles);

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  wecomUserId?: string;
  department: string;
  jobTitle?: string;
  roles: RoleCode[];
  authorizedSiteCodes?: string[] | null; // 空或包含 'ALL' 表示全集团权限；指定如 ['SZ'] 仅限对应厂区
  mustChangePassword?: boolean;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);
