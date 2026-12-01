import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * QMS-DMS 生产环境 PostgreSQL 纯 SQL 初始化与合规加固迁移脚本
 * - 严格使用显式纯 SQL DDL（严禁调用 TypeORM synchronize，杜绝升级误删列风险）
 * - 创建全部 14 张核心业务表、唯一约束、高频复合索引与 pg_trgm 全文检索 GIN 索引
 * - 自动绑定 audit_logs 数据库级不可篡改触发器 (trg_audit_logs_immutable)
 */
export class InitialProductionSchema1735000000000 implements MigrationInterface {
  name = 'InitialProductionSchema1735000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pg_trgm";`);

    // 1. roles
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "roles" (
        "code" varchar(40) NOT NULL,
        "name" varchar(80) NOT NULL,
        "description" text,
        "permissions" text,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_roles_code" PRIMARY KEY ("code")
      );
    `);

    // 2. users
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "username" varchar(64) NOT NULL,
        "passwordHash" varchar(120) NOT NULL,
        "displayName" varchar(80) NOT NULL,
        "wecomUserId" varchar(80),
        "department" varchar(80) NOT NULL,
        "jobTitle" varchar(80),
        "email" varchar(120),
        "roles" text NOT NULL,
        "authorizedSiteCodes" text,
        "active" boolean NOT NULL DEFAULT true,
        "tokenVersion" integer NOT NULL DEFAULT 1,
        "mustChangePassword" boolean NOT NULL DEFAULT false,
        "lastSyncedAt" varchar(40),
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_users_username" ON "users" ("username");`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_users_wecomUserId" ON "users" ("wecomUserId") WHERE "wecomUserId" IS NOT NULL;`);

    // 3. templates
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "templates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "code" varchar(64) NOT NULL,
        "name" varchar(120) NOT NULL,
        "category" varchar(20) NOT NULL,
        "numberingPrefix" varchar(30) NOT NULL,
        "templateVersion" varchar(20) NOT NULL DEFAULT 'V1.0',
        "headerConfig" text NOT NULL,
        "requiredSections" text NOT NULL,
        "sampleContent" text NOT NULL,
        "richSampleContent" text,
        "storageKey" varchar(255),
        "isActive" boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_templates_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_templates_code" ON "templates" ("code");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_templates_category" ON "templates" ("category");`);

    // 4. files
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "files" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "docNumber" varchar(80) NOT NULL,
        "siteCode" varchar(20) NOT NULL DEFAULT 'HQ',
        "processCode" varchar(20) NOT NULL DEFAULT 'SP07',
        "docLevel" varchar(16) NOT NULL DEFAULT 'WI',
        "parentFileId" varchar(64),
        "seqNo" integer NOT NULL DEFAULT 1,
        "cascadeAlert" text,
        "cascadeTaskNo" varchar(64),
        "linkedIssueNo" varchar(80),
        "title" varchar(200) NOT NULL,
        "category" varchar(20) NOT NULL,
        "department" varchar(80) NOT NULL,
        "currentVersion" varchar(20) NOT NULL DEFAULT 'V1.0',
        "status" varchar(20) NOT NULL DEFAULT 'DRAFT',
        "effectiveDate" varchar(40),
        "reviewDate" varchar(40),
        "distributionScope" text NOT NULL,
        "confidentialityLevel" varchar(30) NOT NULL DEFAULT 'INTERNAL',
        "isoClause" varchar(64),
        "requireTrainingBeforeEffective" boolean NOT NULL DEFAULT false,
        "requireTrainingExam" boolean NOT NULL DEFAULT false,
        "templateId" varchar(64),
        "currentEffectiveVersionId" varchar(64),
        "workingVersionId" varchar(64),
        "ownerId" varchar(64) NOT NULL,
        "ownerName" varchar(80) NOT NULL,
        "reviewerIds" text,
        "searchText" text,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_files_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_files_docNumber" ON "files" ("docNumber");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_siteCode" ON "files" ("siteCode");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_processCode" ON "files" ("processCode");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_parentFileId" ON "files" ("parentFileId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_title" ON "files" ("title");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_category" ON "files" ("category");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_department" ON "files" ("department");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_status" ON "files" ("status");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_reviewDate" ON "files" ("reviewDate");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_site_status" ON "files" ("siteCode", "status");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_dept_status" ON "files" ("department", "status");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_files_owner_id" ON "files" ("ownerId");`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_files_search_trgm"
      ON "files" USING gin (("docNumber" || ' ' || "title" || ' ' || COALESCE("searchText", '')) gin_trgm_ops);
    `);

    // 5. file_versions
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "file_versions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "fileId" uuid NOT NULL,
        "versionNo" varchar(20) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'DRAFT',
        "storageKey" varchar(500),
        "originalFileName" varchar(255),
        "mimeType" varchar(120),
        "wecomDocUrl" varchar(600),
        "textContent" text,
        "richContent" text,
        "changeSummary" text,
        "templateId" varchar(64),
        "formatCheckPassed" boolean NOT NULL DEFAULT false,
        "formatCheckReport" text,
        "creatorId" varchar(64) NOT NULL,
        "creatorName" varchar(80) NOT NULL,
        "reviewerIds" text,
        "approvedById" varchar(64),
        "approvedByName" varchar(80),
        "approvalSignatureHash" varchar(120),
        "approvedAt" varchar(40),
        "effectiveAt" varchar(40),
        "obsoletedAt" varchar(40),
        "obsoleteReason" varchar(255),
        "isLocked" boolean NOT NULL DEFAULT false,
        "revisionLock" integer NOT NULL DEFAULT 1,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_file_versions_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_file_versions_fileId" FOREIGN KEY ("fileId") REFERENCES "files"("id") ON DELETE CASCADE
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_file_versions_file_ver" ON "file_versions" ("fileId", "versionNo");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_file_versions_fileId" ON "file_versions" ("fileId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_file_versions_status" ON "file_versions" ("status");`);

    // 6. approvals
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "approvals" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "approvalNo" varchar(64) NOT NULL,
        "fileId" varchar(64) NOT NULL,
        "versionId" varchar(64) NOT NULL,
        "versionNo" varchar(20) NOT NULL,
        "docNumber" varchar(80) NOT NULL,
        "docTitle" varchar(200) NOT NULL,
        "externalApprovalNo" varchar(120) NOT NULL,
        "externalSystem" varchar(80) NOT NULL DEFAULT 'MANUAL_BRIDGE',
        "drafterId" varchar(64) NOT NULL,
        "drafterName" varchar(80) NOT NULL,
        "approverId" varchar(64),
        "approverName" varchar(80),
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "comment" text,
        "signatureHash" varchar(120),
        "decidedAt" varchar(40),
        "rawCallbackPayload" text,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_approvals_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_approvals_approvalNo" ON "approvals" ("approvalNo");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_approvals_fileId" ON "approvals" ("fileId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_approvals_versionId" ON "approvals" ("versionId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_approvals_externalApprovalNo" ON "approvals" ("externalApprovalNo");`);

    // 7. audit_logs (append-only)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "audit_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "seqNo" integer NOT NULL,
        "operatorId" varchar(64) NOT NULL,
        "operatorName" varchar(80) NOT NULL,
        "operatorRoles" varchar(120),
        "action" varchar(50) NOT NULL,
        "targetType" varchar(40) NOT NULL,
        "targetId" varchar(80) NOT NULL,
        "docNumber" varchar(80),
        "versionNo" varchar(20),
        "beforeSummary" text,
        "afterSummary" text,
        "ipAddress" varchar(64),
        "prevHash" varchar(64) NOT NULL,
        "entryHash" varchar(64) NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audit_logs_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_audit_logs_seqNo" ON "audit_logs" ("seqNo");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_audit_logs_operatorId" ON "audit_logs" ("operatorId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_audit_logs_action" ON "audit_logs" ("action");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_audit_logs_targetType" ON "audit_logs" ("targetType");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_audit_logs_targetId" ON "audit_logs" ("targetId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_audit_logs_docNumber" ON "audit_logs" ("docNumber");`);

    // 8. trainings
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "trainings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "fileId" varchar(64) NOT NULL,
        "versionId" varchar(64) NOT NULL,
        "docNumber" varchar(80) NOT NULL,
        "docTitle" varchar(200) NOT NULL,
        "versionNo" varchar(20) NOT NULL,
        "userId" varchar(64) NOT NULL,
        "userName" varchar(80) NOT NULL,
        "department" varchar(80) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'NOT_STARTED',
        "requireExam" boolean NOT NULL DEFAULT false,
        "examScore" integer,
        "passScore" integer NOT NULL DEFAULT 80,
        "examQuestions" text,
        "dueDate" varchar(40),
        "readAt" varchar(40),
        "passedAt" varchar(40),
        "acknowledgeNote" varchar(255),
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_trainings_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_trainings_file_ver_user" ON "trainings" ("fileId", "versionId", "userId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trainings_fileId" ON "trainings" ("fileId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trainings_versionId" ON "trainings" ("versionId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trainings_userId" ON "trainings" ("userId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trainings_status" ON "trainings" ("status");`);

    // 9. ai_records
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ai_records" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "fileId" varchar(64) NOT NULL,
        "versionId" varchar(64),
        "docNumber" varchar(80) NOT NULL,
        "versionNo" varchar(20),
        "taskType" varchar(40) NOT NULL,
        "confidentialityLevel" varchar(30) NOT NULL,
        "blockedPublicCloud" boolean NOT NULL DEFAULT false,
        "routingChannel" varchar(40) NOT NULL,
        "modelVersion" varchar(80) NOT NULL,
        "promptVersion" varchar(40) NOT NULL,
        "inputSnapshot" text,
        "suggestionPayload" text NOT NULL,
        "humanConfirmed" boolean NOT NULL DEFAULT false,
        "humanModifiedPayload" text,
        "confirmedById" varchar(64),
        "confirmedByName" varchar(80),
        "confirmedAt" varchar(40),
        "requestedById" varchar(64) NOT NULL,
        "requestedByName" varchar(80) NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ai_records_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ai_records_fileId" ON "ai_records" ("fileId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ai_records_versionId" ON "ai_records" ("versionId");`);

    // 10. system_settings
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "system_settings" (
        "key" varchar(80) NOT NULL,
        "category" varchar(30) NOT NULL,
        "label" varchar(120) NOT NULL,
        "value" text NOT NULL DEFAULT '',
        "valueType" varchar(20) NOT NULL DEFAULT 'string',
        "options" text,
        "description" text,
        "isReadOnly" boolean NOT NULL DEFAULT false,
        "updatedByName" varchar(80),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_system_settings_key" PRIMARY KEY ("key")
      );
    `);

    // 11. qms_processes
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "qms_processes" (
        "code" varchar(20) NOT NULL,
        "group" varchar(16) NOT NULL,
        "name" varchar(80) NOT NULL,
        "fullName" varchar(160) NOT NULL,
        "owner" varchar(80) NOT NULL DEFAULT '质量部',
        "dept" varchar(80) NOT NULL DEFAULT '质量部',
        "kpiName" varchar(80) NOT NULL DEFAULT '过程达成率',
        "kpiValue" varchar(40) NOT NULL DEFAULT '98.0%',
        "clauses" text,
        "inputs" text,
        "outputs" text,
        "methods" text,
        "resources" text,
        "sortOrder" integer NOT NULL DEFAULT 100,
        "active" boolean NOT NULL DEFAULT true,
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_qms_processes_code" PRIMARY KEY ("code")
      );
    `);

    // 12. qms_sites
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "qms_sites" (
        "code" varchar(20) NOT NULL,
        "name" varchar(100) NOT NULL,
        "region" varchar(80),
        "address" varchar(200),
        "isDefault" boolean NOT NULL DEFAULT false,
        "sortOrder" integer NOT NULL DEFAULT 100,
        "active" boolean NOT NULL DEFAULT true,
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_qms_sites_code" PRIMARY KEY ("code")
      );
    `);

    // 13. qms_organizations
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "qms_organizations" (
        "code" varchar(30) NOT NULL,
        "name" varchar(100) NOT NULL,
        "siteCode" varchar(20) NOT NULL DEFAULT 'HQ',
        "parentCode" varchar(30),
        "managerName" varchar(80),
        "sortOrder" integer NOT NULL DEFAULT 100,
        "active" boolean NOT NULL DEFAULT true,
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_qms_organizations_code" PRIMARY KEY ("code")
      );
    `);

    // 14. ops_tickets (AI 智能运维工单表)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ops_tickets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "ticketNo" varchar(40) NOT NULL,
        "requesterId" varchar(64) NOT NULL,
        "requesterName" varchar(80) NOT NULL,
        "requesterDepartment" varchar(80) NOT NULL,
        "requesterRoles" text NOT NULL,
        "rawPrompt" text NOT NULL,
        "toolName" varchar(64) NOT NULL,
        "actionTitle" varchar(180) NOT NULL,
        "riskLevel" varchar(16) NOT NULL DEFAULT 'MEDIUM',
        "params" text NOT NULL,
        "previewSummary" text,
        "status" varchar(24) NOT NULL DEFAULT 'AWAITING_CONFIRM',
        "aiRoutingChannel" varchar(40) NOT NULL DEFAULT 'LOCAL_OPS_ENGINE',
        "aiModelVersion" varchar(80) NOT NULL DEFAULT 'qms-ops-planner-v1.0',
        "approverId" varchar(64),
        "approverName" varchar(80),
        "executedAt" varchar(40),
        "executionResult" text,
        "decisionNote" text,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ops_tickets_id" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ops_tickets_ticketNo" ON "ops_tickets" ("ticketNo");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ops_tickets_requesterId" ON "ops_tickets" ("requesterId");`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ops_tickets_status_createdAt" ON "ops_tickets" ("status", "createdAt");`);

    // 不可篡改审计表数据库级硬锁触发器
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'COMPLIANCE REDLINE: audit_logs is append-only and cannot be modified or deleted (ISO 9001 / IATF 16949)';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit_logs_immutable'
        ) THEN
          CREATE TRIGGER trg_audit_logs_immutable
          BEFORE UPDATE OR DELETE ON audit_logs
          FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS prevent_audit_log_mutation();`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ops_tickets";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "qms_organizations";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "qms_sites";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "qms_processes";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "system_settings";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_records";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "trainings";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "audit_logs";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "approvals";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "file_versions";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "files";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "templates";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "roles";`);
  }
}
