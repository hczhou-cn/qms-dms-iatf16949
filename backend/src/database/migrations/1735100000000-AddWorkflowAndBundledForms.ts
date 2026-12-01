import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 增量生产迁移：为审批单补充 7 步工作流节点/合并四阶表单/外部推送状态，为文件表补充额外培训对象与默认审批配置
 */
export class AddWorkflowAndBundledForms1735100000000 implements MigrationInterface {
  name = 'AddWorkflowAndBundledForms1735100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "approvals"
        ADD COLUMN IF NOT EXISTS "workflowNodes" text,
        ADD COLUMN IF NOT EXISTS "currentStepKey" varchar(32),
        ADD COLUMN IF NOT EXISTS "bundledItems" text,
        ADD COLUMN IF NOT EXISTS "pushStatus" varchar(32),
        ADD COLUMN IF NOT EXISTS "pushReceipt" text;
    `);

    await queryRunner.query(`
      ALTER TABLE "files"
        ADD COLUMN IF NOT EXISTS "trainingExtraUserIds" text,
        ADD COLUMN IF NOT EXISTS "defaultWorkflowConfig" text;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "files"
        DROP COLUMN IF EXISTS "defaultWorkflowConfig",
        DROP COLUMN IF EXISTS "trainingExtraUserIds";
    `);

    await queryRunner.query(`
      ALTER TABLE "approvals"
        DROP COLUMN IF EXISTS "pushReceipt",
        DROP COLUMN IF EXISTS "pushStatus",
        DROP COLUMN IF EXISTS "bundledItems",
        DROP COLUMN IF EXISTS "currentStepKey",
        DROP COLUMN IF EXISTS "workflowNodes";
    `);
  }
}
