import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @IsString()
  @IsNotEmpty({ message: '请输入登录用户名' })
  @MaxLength(64)
  username: string;

  @IsString()
  @IsNotEmpty({ message: '请输入登录密码' })
  @MaxLength(128)
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: '请输入原密码' })
  oldPassword: string;

  @IsString()
  @IsNotEmpty({ message: '请输入新密码' })
  @MaxLength(64)
  newPassword: string;
}

export class WecomCallbackDto {
  @IsOptional()
  @IsString()
  @MaxLength(256)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  mockWecomUserId?: string;
}
