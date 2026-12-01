# QMS-DMS 质量体系文件文控系统（ISO 9001 / IATF 16949）

面向 100–200 人制造企业的轻量化质量体系文件全生命周期文控系统，打通**企业微信扫码登录/通讯录同步**、**企微文档在线协同**与**外部审批流状态回调**，严格内建不可绕过的合规红线。

## 核心架构
- **前端**：Vue 3 + TypeScript + Element Plus + ECharts（多视图驾驶舱、受控台账、带水印受控预览、Diff 差异对比）
- **后端**：NestJS + TypeScript + TypeORM + Swagger（`/api/docs`）
- **存储与基础件**：PostgreSQL 16（含全文检索与审计表防篡改触发器）+ MinIO（受控附件存储）+ Redis 7
- **部署**：Docker Compose 一键私有化部署；同时支持零依赖本地模式（`DB_TYPE=sqljs`）快速启动与自动化验收

## 快速启动

### 方式一：Docker Compose 生产/私有化一键部署（推荐）
```bash
cd qms-dms
cp .env.example .env
# 按需修改 .env 中的数据库密码、企微 CorpID、外部审批 Webhook 密钥及国内大模型 API
docker compose up -d --build
```
- 访问前端界面：`http://localhost:8080`
- 访问后端 Swagger API 文档：`http://localhost:3000/api/docs`
- 访问 MinIO 控制台：`http://localhost:9001`

### 方式二：本地开发 / 零依赖快速体验
```bash
# 终端 1：启动后端（默认自动初始化演示数据，端口 3000）
cd qms-dms/backend && pnpm start:dev

# 终端 2：启动前端（端口 5173，已配置 /api 代理至 3000）
cd qms-dms/frontend && pnpm dev
```

### 运行全链路验收与合规红线自动化测试
```bash
cd qms-dms/backend && pnpm test:e2e
```

## 内置演示角色账号（默认密码 `Qms@2026`，也支持登录页一键模拟企微扫码）
| 用户名 | 姓名 | 角色 | 权限边界说明 |
| :--- | :--- | :--- | :--- |
| `admin` | 系统管理员 | `ADMIN` | 系统配置、企微组织同步、RBAC 授权、哈希链校验 |
| `dcc_li` | 李梅（文控员） | `DOC_CONTROLLER` | 受控台账、模板、批量导入、生效发布、作废归档、外部审批同步 |
| `qm_wang` | 王磊（质量经理） | `QUALITY_MANAGER` | 质量管理者视图、复审监管、批准同步、外审取证 |
| `pm_zhang` | 张伟（生产主管） | `DEPT_MANAGER` | 部门负责人视图、本部门文件起草与修订 |
| `auditor_zhou` | 周审核（外审员） | `AUDITOR` | **全局严格只读**，可看有效/作废水印版、审计追踪，一键导出外审证据包 |
| `emp_liu` | 刘芳（产线班长） | `EMPLOYEE` | **一人一版隔离**：仅看本岗位当前有效版，永不可见草稿与作废版；在线阅读确认与随堂测验 |

## 配套文档
- [Docker Compose 私有化部署说明](docs/DEPLOYMENT.md)
- [管理员与文控员操作手册](docs/ADMIN_MANUAL.md)
