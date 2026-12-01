import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export class UpdateStampConfigDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  applyToDocx?: boolean;

  @IsOptional()
  @IsBoolean()
  applyToPdf?: boolean;

  @IsOptional()
  @IsBoolean()
  applyToPreview?: boolean;

  @IsOptional()
  @IsIn(['DOUBLE_RECT', 'RECTANGLE', 'OVAL', 'CIRCLE'])
  shape?: 'DOUBLE_RECT' | 'RECTANGLE' | 'OVAL' | 'CIRCLE';

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-25)
  @Max(25)
  rotationDeg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.35)
  @Max(1)
  opacity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.7)
  @Max(1.3)
  scale?: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  issuerText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  effectiveTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  effectiveSubtitle?: string;

  @IsOptional()
  @Matches(HEX_COLOR_RE, { message: '有效章颜色需为 6 位十六进制色值，如 #DC2626' })
  effectiveColor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  obsoleteTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  obsoleteSubtitle?: string;

  @IsOptional()
  @Matches(HEX_COLOR_RE, { message: '作废章颜色需为 6 位十六进制色值，如 #991B1B' })
  obsoleteColor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  draftTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  draftSubtitle?: string;

  @IsOptional()
  @Matches(HEX_COLOR_RE, { message: '草稿章颜色需为 6 位十六进制色值，如 #D97706' })
  draftColor?: string;

  @IsOptional()
  @IsBoolean()
  showDocNumber?: boolean;

  @IsOptional()
  @IsBoolean()
  showVersion?: boolean;

  @IsOptional()
  @IsBoolean()
  showDate?: boolean;

  @IsOptional()
  @IsBoolean()
  useCustomImage?: boolean;
}

export class PreviewStampPngDto extends UpdateStampConfigDto {
  @IsOptional()
  @IsIn(['EFFECTIVE', 'OBSOLETE', 'DRAFT', 'IN_REVIEW', 'APPROVED'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  docNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  versionNo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  dateText?: string;
}
