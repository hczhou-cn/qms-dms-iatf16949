import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { RoleCode } from '../../../common/enums';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty({ message: '登录用户名不能为空' })
  @MaxLength(64)
  username: string;

  @IsString()
  @IsNotEmpty({ message: '人员姓名不能为空' })
  @MaxLength(80)
  displayName: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;

  @IsString()
  @IsNotEmpty({ message: '所属部门不能为空' })
  @MaxLength(80)
  department: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  jobTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  wecomUserId?: string;

  @IsArray()
  @IsEnum(RoleCode, { each: true })
  roles: RoleCode[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  authorizedSiteCodes?: string[];
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  jobTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  wecomUserId?: string;

  @IsOptional()
  @IsArray()
  @IsEnum(RoleCode, { each: true })
  roles?: RoleCode[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  authorizedSiteCodes?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  newPassword?: string;
}

export class UpdateUserRolesDto {
  @IsArray()
  @IsEnum(RoleCode, { each: true })
  roles: RoleCode[];
}

export class HandoverUserDto {
  @IsString()
  @IsNotEmpty({ message: '请选择接任责任人' })
  targetUserId: string;

  @IsOptional()
  @IsBoolean()
  deactivateSource?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}

export class UpdateRoleDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}
