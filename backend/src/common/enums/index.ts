export enum FileCategory {
  QM = 'QM', // 质量手册
  QP = 'QP', // 程序文件
  WI = 'WI', // 作业指导书
  FM = 'FM', // 表单/记录模板
  EX = 'EX', // 外来文件（国标/IATF/客户标准）
}

export const FILE_CATEGORY_LABELS: Record<FileCategory, string> = {
  [FileCategory.QM]: '质量手册',
  [FileCategory.QP]: '程序文件',
  [FileCategory.WI]: '作业指导书',
  [FileCategory.FM]: '表单记录',
  [FileCategory.EX]: '外来文件',
};

export enum FileStatus {
  DRAFT = 'DRAFT',           // 草稿
  IN_REVIEW = 'IN_REVIEW',   // 评审中
  APPROVED = 'APPROVED',     // 已批准（等待生效或等待培训合格生效）
  EFFECTIVE = 'EFFECTIVE',   // 已生效（只读锁定）
  OBSOLETE = 'OBSOLETE',     // 已作废（仅管理员/审核员可见，带作废水印）
}

export const FILE_STATUS_LABELS: Record<FileStatus, string> = {
  [FileStatus.DRAFT]: '草稿',
  [FileStatus.IN_REVIEW]: '评审中',
  [FileStatus.APPROVED]: '已批准',
  [FileStatus.EFFECTIVE]: '已生效',
  [FileStatus.OBSOLETE]: '已作废',
};

/**
 * 严格状态机流转白名单（写入代码，不可绕过）
 * 草稿 → 评审中 → 已批准 → 已生效 → (复审/修订生成新草稿)
 * 已生效 → 已作废
 * 评审中 → 草稿（仅外部审批驳回）
 */
export const ALLOWED_VERSION_TRANSITIONS: Record<FileStatus, FileStatus[]> = {
  [FileStatus.DRAFT]: [FileStatus.IN_REVIEW],
  [FileStatus.IN_REVIEW]: [FileStatus.APPROVED, FileStatus.DRAFT],
  [FileStatus.APPROVED]: [FileStatus.EFFECTIVE],
  [FileStatus.EFFECTIVE]: [FileStatus.OBSOLETE],
  [FileStatus.OBSOLETE]: [],
};

export enum ConfidentialityLevel {
  PUBLIC = 'PUBLIC',                       // 公开（体系通用文件）
  INTERNAL = 'INTERNAL',                   // 内部受控
  CONFIDENTIAL = 'CONFIDENTIAL',           // 机密（禁止公有云AI）
  CUSTOMER_DRAWING = 'CUSTOMER_DRAWING',   // 客户图纸/规范（严禁公有云AI）
  IATF_SPECIAL = 'IATF_SPECIAL',           // IATF 16949 特殊特性/控制计划（严禁公有云AI）
}

export const CONFIDENTIALITY_LABELS: Record<ConfidentialityLevel, string> = {
  [ConfidentialityLevel.PUBLIC]: '公开',
  [ConfidentialityLevel.INTERNAL]: '内部受控',
  [ConfidentialityLevel.CONFIDENTIAL]: '机密（禁公有云AI）',
  [ConfidentialityLevel.CUSTOMER_DRAWING]: '客户图纸（禁公有云AI）',
  [ConfidentialityLevel.IATF_SPECIAL]: 'IATF特殊特性（禁公有云AI）',
};

/**
 * 硬编码红线：以下密级绝对禁止发送至任何外部公有云大模型 API
 */
export const BLOCKED_PUBLIC_AI_LEVELS: ConfidentialityLevel[] = [
  ConfidentialityLevel.CONFIDENTIAL,
  ConfidentialityLevel.CUSTOMER_DRAWING,
  ConfidentialityLevel.IATF_SPECIAL,
];

export enum RoleCode {
  ADMIN = 'ADMIN',                     // 系统管理员
  DOC_CONTROLLER = 'DOC_CONTROLLER',   // 文控员（DCC）
  QUALITY_MANAGER = 'QUALITY_MANAGER', // 质量管理者代表 / 质量经理
  DEPT_MANAGER = 'DEPT_MANAGER',       // 部门负责人
  AUDITOR = 'AUDITOR',                 // 外审员（全局严格只读）
  EMPLOYEE = 'EMPLOYEE',               // 普通员工（仅看当前有效版）
}

export const ROLE_LABELS: Record<RoleCode, string> = {
  [RoleCode.ADMIN]: '系统管理员',
  [RoleCode.DOC_CONTROLLER]: '文控员 (DCC)',
  [RoleCode.QUALITY_MANAGER]: '质量管理者',
  [RoleCode.DEPT_MANAGER]: '部门负责人',
  [RoleCode.AUDITOR]: '外审员 (只读)',
  [RoleCode.EMPLOYEE]: '普通员工',
};

export enum ApprovalStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum TrainingStatus {
  NOT_STARTED = 'NOT_STARTED',   // 未参加
  READ = 'READ',                 // 已读
  PENDING_EXAM = 'PENDING_EXAM', // 待考核
  PASSED = 'PASSED',             // 已通过
}

export const TRAINING_STATUS_LABELS: Record<TrainingStatus, string> = {
  [TrainingStatus.NOT_STARTED]: '未参加',
  [TrainingStatus.READ]: '已读',
  [TrainingStatus.PENDING_EXAM]: '待考核',
  [TrainingStatus.PASSED]: '已通过',
};

export enum AuditAction {
  USER_LOGIN = 'USER_LOGIN',
  USER_LOGOUT = 'USER_LOGOUT',
  USER_PASSWORD_CHANGED = 'USER_PASSWORD_CHANGED',
  USER_CREATED = 'USER_CREATED',
  USER_UPDATED = 'USER_UPDATED',
  USER_HANDOVER_COMPLETED = 'USER_HANDOVER_COMPLETED',
  ROLE_CREATED = 'ROLE_CREATED',
  ROLE_UPDATED = 'ROLE_UPDATED',
  SYSTEM_SETTING_UPDATED = 'SYSTEM_SETTING_UPDATED',
  MASTER_DATA_CREATED = 'MASTER_DATA_CREATED',
  MASTER_DATA_UPDATED = 'MASTER_DATA_UPDATED',
  MASTER_DATA_DELETED = 'MASTER_DATA_DELETED',
  COMPLIANCE_SCAN_EXECUTED = 'COMPLIANCE_SCAN_EXECUTED',
  NOTIFICATION_DISPATCHED = 'NOTIFICATION_DISPATCHED',
  AI_OPS_TICKET_CREATED = 'AI_OPS_TICKET_CREATED',
  AI_OPS_EXECUTED = 'AI_OPS_EXECUTED',
  AI_OPS_REJECTED = 'AI_OPS_REJECTED',
  FILE_DOWNLOADED = 'FILE_DOWNLOADED',
  WECOM_ORG_SYNC = 'WECOM_ORG_SYNC',
  FILE_CREATED = 'FILE_CREATED',
  FILE_UPDATED = 'FILE_UPDATED',
  DRAFT_DELETED = 'DRAFT_DELETED',
  FILE_BATCH_IMPORTED = 'FILE_BATCH_IMPORTED',
  VERSION_CREATED = 'VERSION_CREATED',
  FORMAT_CHECKED = 'FORMAT_CHECKED',
  SUBMITTED_FOR_REVIEW = 'SUBMITTED_FOR_REVIEW',
  APPROVAL_APPROVED = 'APPROVAL_APPROVED',
  APPROVAL_REJECTED = 'APPROVAL_REJECTED',
  APPROVAL_SOD_BLOCKED = 'APPROVAL_SOD_BLOCKED',
  VERSION_EFFECTIVE = 'VERSION_EFFECTIVE',
  VERSION_OBSOLETED = 'VERSION_OBSOLETED',
  FILE_REVIEW_CONFIRMED = 'FILE_REVIEW_CONFIRMED',
  FILE_OBSOLETED = 'FILE_OBSOLETED',
  TRAINING_GENERATED = 'TRAINING_GENERATED',
  TRAINING_READ = 'TRAINING_READ',
  TRAINING_EXAM_SUBMITTED = 'TRAINING_EXAM_SUBMITTED',
  TRAINING_PASSED = 'TRAINING_PASSED',
  WECOM_NUDGE_SENT = 'WECOM_NUDGE_SENT',
  AI_SUGGESTION_GENERATED = 'AI_SUGGESTION_GENERATED',
  AI_PUBLIC_CLOUD_BLOCKED = 'AI_PUBLIC_CLOUD_BLOCKED',
  AI_SUGGESTION_CONFIRMED = 'AI_SUGGESTION_CONFIRMED',
  TEMPLATE_CREATED = 'TEMPLATE_CREATED',
  TEMPLATE_UPDATED = 'TEMPLATE_UPDATED',
  EVIDENCE_PACK_EXPORTED = 'EVIDENCE_PACK_EXPORTED',
  SECURITY_ACCESS_DENIED = 'SECURITY_ACCESS_DENIED',
}

export enum AiTaskType {
  DIFF_IMPACT = 'DIFF_IMPACT',
  FORMAT_CHECK = 'FORMAT_CHECK',
  DUPLICATE_CONFLICT = 'DUPLICATE_CONFLICT',
  PRE_AUDIT = 'PRE_AUDIT',
  SMART_INGEST = 'SMART_INGEST',
  POLISH_CLAUSE = 'POLISH_CLAUSE',
}
