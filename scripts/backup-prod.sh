#!/usr/bin/env bash
# QMS-DMS 生产环境自动化备份脚本（满足 ISO 9001 / IATF 16949 电子记录灾备审计要求）
# 用法：
#   ./scripts/backup-prod.sh                    # 默认备份到 ./backups，保留 30 天
#   BACKUP_DIR=/mnt/nas/qms RETENTION_DAYS=90 ./scripts/backup-prod.sh
# 建议添加到 crontab 每日凌晨 02:30 自动执行：
#   30 2 * * * /path/to/qms-dms/scripts/backup-prod.sh >> /var/log/qms-backup.log 2>&1

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-$ROOT_DIR/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env.prod}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date +%Y%m%d_%H%M%S)"
TARGET_DIR="$BACKUP_DIR/$STAMP"

if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

DB_USER="${DB_USER:-qms_admin}"
DB_NAME="${DB_NAME:-qms_dms}"

mkdir -p "$TARGET_DIR"
echo "[$(date '+%F %T')] 开始执行 QMS-DMS 生产全量备份 -> $TARGET_DIR"

# 1. PostgreSQL 逻辑全量备份（gzip 压缩 + 事务一致性快照）
echo "[1/3] 备份 PostgreSQL 数据库 ($DB_NAME)..."
docker compose -f "$COMPOSE_FILE" exec -T postgres \
  pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner \
  | gzip -9 > "$TARGET_DIR/postgres_${DB_NAME}.sql.gz"

# 2. MinIO 对象存储文件卷备份（受控附件 / 印章 / 流程图高清图）
echo "[2/3] 备份 MinIO 受控附件存储卷..."
docker compose -f "$COMPOSE_FILE" exec -T minio \
  tar -czf - -C /data . > "$TARGET_DIR/minio_data.tar.gz"

# 3. 生成 SHA-256 校验清单（用于外审验证备份完整性）
echo "[3/3] 生成备份包 SHA-256 完整性校验码..."
(cd "$TARGET_DIR" && sha256sum postgres_"${DB_NAME}".sql.gz minio_data.tar.gz > SHA256SUMS.txt)

# 自动清理超期历史备份
if [ "$RETENTION_DAYS" -gt 0 ] 2>/dev/null; then
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -mtime +"$RETENTION_DAYS" -exec rm -rf {} +
fi

echo "[$(date '+%F %T')] 备份完成！校验文件：$TARGET_DIR/SHA256SUMS.txt"
echo ""
echo "=== 灾难恢复参考命令 ==="
echo "1) 校验备份完整性: (cd $TARGET_DIR && sha256sum -c SHA256SUMS.txt)"
echo "2) 恢复 PostgreSQL: gunzip -c $TARGET_DIR/postgres_${DB_NAME}.sql.gz | docker compose -f $COMPOSE_FILE exec -T postgres psql -U $DB_USER -d $DB_NAME"
echo "3) 恢复 MinIO 文件: docker compose -f $COMPOSE_FILE exec -T minio tar -xzf - -C /data < $TARGET_DIR/minio_data.tar.gz"
