import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class OpsChatDto {
  @IsString()
  @IsNotEmpty({ message: '请输入运维指令或需求描述' })
  @MaxLength(2000)
  prompt: string;
}

export class OpsDecisionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  decisionNote?: string;
}

export class OpsRejectDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
