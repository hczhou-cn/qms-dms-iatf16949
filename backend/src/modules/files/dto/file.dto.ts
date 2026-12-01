import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ConfidentialityLevel, FileCategory } from '../../../common/enums';

export class AttachedFormInputDto {
  @IsString()
  @IsNotEmpty({ message: '附带四阶表单名称不能为空' })
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  isoClause?: string;

  @IsOptional()
  @IsEnum(ConfidentialityLevel)
  confidentialityLevel?: ConfidentialityLevel;

  @IsOptional()
  @IsString()
  templateId?: string;
}

export class CreateFileDto {
  @IsString()
  @IsNotEmpty({ message: '受控文件编号不能为空' })
  @MaxLength(80)
  docNumber: string;

  @IsString()
  @IsNotEmpty({ message: '文件标题不能为空' })
  @MaxLength(200)
  title: string;

  @IsEnum(FileCategory)
  category: FileCategory;

  @IsString()
  @IsNotEmpty({ message: '归口部门不能为空' })
  @MaxLength(80)
  department: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  siteCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  processCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  docLevel?: string;

  @IsOptional()
  @IsString()
  parentFileId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  seqNo?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  linkedIssueNo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  reviewDate?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  distributionScope?: string[];

  @IsOptional()
  @IsEnum(ConfidentialityLevel)
  confidentialityLevel?: ConfidentialityLevel;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  isoClause?: string;

  @IsOptional()
  @IsString()
  templateId?: string;

  @IsOptional()
  @IsBoolean()
  requireTrainingBeforeEffective?: boolean;

  @IsOptional()
  @IsBoolean()
  requireTrainingExam?: boolean;

  @IsOptional()
  @IsString()
  wecomDocUrl?: string;

  @IsOptional()
  @IsString()
  textContent?: string;

  @IsOptional()
  @IsString()
  richContent?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  reviewerIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  trainingExtraUserIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachedFormInputDto)
  attachedForms?: AttachedFormInputDto[];
}

export class UpdateDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  reviewDate?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  distributionScope?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  trainingExtraUserIds?: string[];

  @IsOptional()
  @IsEnum(ConfidentialityLevel)
  confidentialityLevel?: ConfidentialityLevel;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  isoClause?: string;

  @IsOptional()
  @IsBoolean()
  requireTrainingBeforeEffective?: boolean;

  @IsOptional()
  @IsBoolean()
  requireTrainingExam?: boolean;

  @IsOptional()
  @IsString()
  wecomDocUrl?: string;

  @IsOptional()
  @IsString()
  textContent?: string;

  @IsOptional()
  @IsString()
  richContent?: string;

  @IsOptional()
  @IsString()
  changeSummary?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  revisionLock?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  expectedRevisionLock?: number;
}

export class SubmitReviewDto {
  @IsOptional()
  @IsString()
  externalSystem?: string;

  @IsOptional()
  @IsString()
  externalApprovalNo?: string;

  @IsOptional()
  @IsString()
  changeSummary?: string;

  // 7 步审批流节点人员配置（stepKey -> userId[]）
  @IsOptional()
  @IsObject()
  workflowSteps?: Record<string, string[]>;

  // 一同合并进本次审批流程的附带四阶表单 (FM) 文件 ID 列表
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bundledFormIds?: string[];

  // 分发与培训对象配置（提交前确认更新）
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  distributionScope?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  trainingExtraUserIds?: string[];

  @IsOptional()
  @IsBoolean()
  requireTrainingBeforeEffective?: boolean;

  @IsOptional()
  @IsBoolean()
  requireTrainingExam?: boolean;
}

export class MakeEffectiveDto {
  @IsOptional()
  @IsString()
  effectiveDate?: string;

  @IsOptional()
  @IsString()
  reviewDate?: string;

  @IsOptional()
  @IsBoolean()
  releaseBundledForms?: boolean;
}

export class ReviseFileDto {
  @IsOptional()
  @IsString()
  changeReason?: string;

  @IsOptional()
  @IsString()
  wecomDocUrl?: string;

  @IsOptional()
  @IsString()
  textContent?: string;
}

export class ObsoleteFileDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ReviewConfirmDto {
  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  nextReviewDate?: string;
}

export class PreviewCodeDto {
  @IsOptional()
  @IsString()
  siteCode?: string;

  @IsString()
  @IsNotEmpty()
  docLevel: string;

  @IsString()
  @IsNotEmpty()
  processCode: string;

  @IsOptional()
  @IsString()
  parentFileId?: string;

  @IsOptional()
  seq?: number | string;
}
