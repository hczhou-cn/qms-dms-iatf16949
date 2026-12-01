-- 启用中文/模糊全文检索扩展
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 数据库层合规红线：创建可复用的触发器函数，禁止对 audit_logs 执行 UPDATE 或 DELETE
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'COMPLIANCE REDLINE: audit_logs is append-only and cannot be modified or deleted (ISO 9001 / IATF 16949)';
END;
$$ LANGUAGE plpgsql;

-- 注意：TypeORM 首次同步建表后，管理员可执行 docs/DEPLOYMENT.md 中的 ALTER/TRIGGER 语句绑定到 audit_logs 表：
-- DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
-- CREATE TRIGGER trg_audit_logs_immutable
-- BEFORE UPDATE OR DELETE ON audit_logs
-- FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
