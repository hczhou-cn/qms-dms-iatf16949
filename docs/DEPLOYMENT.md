# QMS-DMS 私有化部署运维手册（Docker Compose）

## 1. 服务器最低配置建议（100–200 人企业）
- CPU：4 核
- 内存：8 GB
- 磁盘：100 GB SSD（PostgreSQL 数据 + MinIO 受控附件与历史归档）
- 系统：Ubuntu 22.04 / CentOS Stream 9 / Rocky Linux 9，已安装 Docker 24+ 与 Docker Compose v2

## 2. 一键部署步骤

### 步骤 1：准备环境变量
```bash
cd qms-dms
cp .env.example .env
```
生产上线前务必修改 `.env` 中的以下安全项：
- `DB_PASSWORD`：强密码
- `JWT_SECRET`：至少 32 位随机密钥
- `APPROVAL_WEBHOOK_SECRET`：与外部审批流/OA 约定的 HMAC-SHA256 回调密钥
- `ALLOW_DEMO_LOGIN=false`（生产环境关闭演示快捷登录）
- `ALLOW_UNSIGNED_WEBHOOK_DEMO=false`（生产环境强制校验 Webhook 签名）

### 步骤 2：启动全栈服务
```bash
docker compose up -d --build
docker compose ps
```
确认 `qms-dms-postgres`、`qms-dms-redis`、`qms-dms-minio`、`qms-dms-backend`、`qms-dms-frontend` 全部为 `Up (healthy)`。

### 步骤 3：启用 PostgreSQL 数据库级审计防篡改触发器（强烈建议）
后端服务首次启动自动建表后，执行以下 SQL，从数据库引擎层面禁止任何人对 `audit_logs` 执行 `UPDATE` 或 `DELETE`：
```bash
docker exec -i qms-dms-postgres psql -U qms_admin -d qms_dms <<'SQL'
DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
SQL
```

## 3. 企业微信对接配置
1. 登录企业微信管理后台 → 应用管理 → 自建应用「质量体系文控系统」。
2. 获取 `CorpID`、`AgentId`、`Secret`，并开启“企业微信授权登录”，设置可信域名与回调地址 `WECOM_REDIRECT_URI`。
3. 如需通讯录自动同步，将通讯录同步 Secret 填入 `WECOM_CONTACT_SECRET`，并在管理后台点击「同步企业微信组织架构」。
4. 正文在线协同编辑直接复用企业微信文档/腾讯文档：文控员或起草人在企微文档中新建协同文档后，将文档链接粘贴至本系统文件草稿即可。

## 4. 外部审批流 Webhook 对接规范
本系统不自造审批引擎，仅通过以下两个开放接口接收外部审批流状态回调：

### 4.1 通用 OA / 审批流回调接口
- **URL**：`POST /api/approvals/webhook/callback`
- **Header**：`X-QMS-Signature: sha256=<HMAC_SHA256(body, APPROVAL_WEBHOOK_SECRET)>`
- **Body**：
```json
{
  "externalApprovalNo": "OA-20261123-0089",
  "decision": "APPROVED",
  "approverWecomId": "wx_qm_wang",
  "approverName": "王磊",
  "comment": "评审通过，准予受控发布"
}
```
> 若外部审批流回调中的批准人与文件起草人为同一人，系统将强制返回 `403 Forbidden` 并记录 `APPROVAL_SOD_BLOCKED` 违规审计日志。

### 4.2 企业微信审批事件回调适配器
- **URL**：`POST /api/approvals/webhook/wecom`
- **Body**：`{ "SpNo": "企微单号", "SpStatus": 2, "ApproverUserId": "wx_qm_wang", "ApproverName": "王磊", "Speech": "同意" }`（`SpStatus=2` 通过，`3` 驳回）。

## 5. AI 密级防泄露策略配置
- **公开/内部受控文件 (`PUBLIC` / `INTERNAL`)**：可配置国内大模型 OpenAI 兼容接口（如阿里云百炼通义千问 `https://dashscope.aliyuncs.com/compatible-mode/v1` 或 DeepSeek），未配置时自动平滑降级为本地规则摘要引擎。
- **保密/客户图纸/IATF 特殊特性 (`CONFIDENTIAL` / `CUSTOMER_DRAWING` / `IATF_SPECIAL`)**：代码层硬编码禁止发送至任何外部公有云 API。若企业内网部署了私有 Ollama，配置 `LOCAL_OLLAMA_URL=http://host.docker.internal:11434` 即可使用本地大模型；否则强制纯本地规则引擎处理。

## 6. 数据备份与外审留档建议
建议通过宿主机 `cron` 每日凌晨执行 PostgreSQL 逻辑备份与 MinIO 镜像备份：
```bash
0 2 * * * docker exec qms-dms-postgres pg_dump -U qms_admin qms_dms | gzip > /backup/qms_db_$(date +\%F).sql.gz
```
