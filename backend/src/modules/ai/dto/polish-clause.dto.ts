import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class PolishClauseDto {
  @IsString()
  @IsNotEmpty({ message: '文件 ID 不能为空' })
  fileId: string;

  @IsOptional()
  @IsString()
  versionId?: string;

  @IsString()
  @IsNotEmpty({ message: '请先在正文中选中需要规范润色的文字' })
  @MinLength(2, { message: '选中文字过短，请至少选择 2 个字符' })
  @MaxLength(3000, { message: '单次润色文本请控制在 3000 字以内' })
  selectedText: string;

  @IsOptional()
  @IsIn(['ISO_FORMAL', 'QUANTIFY', 'CONCISE'])
  mode?: 'ISO_FORMAL' | 'QUANTIFY' | 'CONCISE';
}
