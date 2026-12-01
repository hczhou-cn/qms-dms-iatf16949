import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  OpsTicket,
  QmsOrganization,
  QmsProcess,
  QmsSite,
  User,
} from '../../entities';
import { AuditAction, ROLE_LABELS, RoleCode } from '../../common/enums';
import { AuthUser } from '../../common/decorators';
import { UsersService } from '../users/users.service';
import { MasterDataService } from '../master-data/master-data.service';
import { SettingsService } from '../settings/settings.service';
import { ComplianceSchedulerService } from '../compliance/compliance-scheduler.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { RedisService } from '../redis/redis.service';
import { StorageService } from '../storage/storage.service';
import {
  buildOpsPlannerSystemPrompt,
  checkComplianceRedline,
  findUserInPrompt,
  OpsToolName,
  ParsedOpsIntent,
  planOpsIntentLocally,
  READ_ONLY_TOOLS,
  SETTING_ALIASES,
} from './ops-intent-planner';

/**
 * QMS-DMS AI 智能运维机器人（Ops Copilot）
 * - 意图规划与合规红线规则已拆出至 ops-intent-planner.ts；本 Service 专注编排、预检、工单审批流与原子执行。
 */
@Injectable()
export class OpsBotService {
  private readonly logger = new Logger(OpsBotService.name);

  constructor(
    @InjectRepository(OpsTicket) private readonly ticketRepo: Repository<OpsTicket>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(QmsSite) private readonly siteRepo: Repository<QmsSite>,
    @InjectRepository(QmsOrganization) private readonly orgRepo: Repository<QmsOrganization>,
    @InjectRepository(QmsProcess) private readonly processRepo: Repository<QmsProcess>,
    private readonly usersService: UsersService,
    private readonly masterDataService: MasterDataService,
    private readonly settingsService: SettingsService,
    private readonly complianceService: ComplianceSchedulerService,
    private readonly notificationsService: NotificationsService,
    private readonly auditService: AuditService,
    private readonly redisService: RedisService,
    private readonly storageService: StorageService,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  private isAdmin(user: AuthUser): boolean {
    return user.roles.includes(RoleCode.ADMIN);
  }

  private canRunReadOps(user: AuthUser): boolean {
    return user.roles.some((r) =>
      [RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER].includes(r),
    );
  }

  /**
   * 1. 混合 AI 意图规划器（优先尝试已配置的国内大模型 / 内网 Ollama 做结构化 Function Calling，未配置或超时无缝切换本地规则规划器）
   */
  private async planIntent(
    prompt: string,
    context: { users: User[]; sites: QmsSite[]; orgs: QmsOrganization[] },
  ): Promise<ParsedOpsIntent> {
    const localPlan = planOpsIntentLocally(prompt, context);

    const runtime = await this.settingsService.getAiRuntimeConfig();
    const cnApiUrl = runtime.cnApiUrl || this.config.get<string>('CN_LLM_API_BASE_URL') || '';
    const cnApiKey = runtime.cnApiKey || this.config.get<string>('CN_LLM_API_KEY') || '';
    const cnModel = runtime.cnModel || this.config.get<string>('CN_LLM_MODEL') || 'qwen-plus';
    const ollamaUrl = runtime.ollamaUrl || this.config.get<string>('LOCAL_OLLAMA_URL') || '';
    const ollamaModel = runtime.ollamaModel || this.config.get<string>('LOCAL_OLLAMA_MODEL') || 'qwen2.5:7b';

    if (!cnApiKey && !ollamaUrl) {
      return localPlan;
    }

    const systemPrompt = buildOpsPlannerSystemPrompt(context);

    if (cnApiUrl && cnApiKey) {
      try {
        const res = await fetch(`${cnApiUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cnApiKey}`,
          },
          body: JSON.stringify({
            model: cnModel,
            temperature: 0.1,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const content = data?.choices?.[0]?.message?.content || '{}';
          const parsed = JSON.parse(content);
          if (parsed?.toolName && parsed.toolName !== 'UNKNOWN') {
            return {
              toolName: parsed.toolName as OpsToolName,
              args: parsed.args || {},
              explanation: parsed.explanation || localPlan.explanation,
              routingChannel: 'CN_LLM_API',
              modelVersion: cnModel,
            };
          }
        }
      } catch (err: any) {
        this.logger.warn(`OpsBot CN_LLM_API planning fallback: ${err?.message}`);
      }
    }

    if (ollamaUrl) {
      try {
        const res = await fetch(`${ollamaUrl.replace(/\/$/, '')}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: ollamaModel,
            stream: false,
            format: 'json',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const parsed = JSON.parse(data?.message?.content || '{}');
          if (parsed?.toolName && parsed.toolName !== 'UNKNOWN') {
            return {
              toolName: parsed.toolName as OpsToolName,
              args: parsed.args || {},
              explanation: parsed.explanation || localPlan.explanation,
              routingChannel: 'LOCAL_OLLAMA',
              modelVersion: `ollama/${ollamaModel}`,
            };
          }
        }
      } catch (err: any) {
        this.logger.warn(`OpsBot Ollama planning fallback: ${err?.message}`);
      }
    }

    return localPlan;
  }

  /**
   * 2. 主入口：处理用户发给 AI 运维机器人的自然语言对话
   */
  async chat(prompt: string, user: AuthUser) {
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) {
      throw new BadRequestException('请输入运维指令或需求描述');
    }

    // A. 合规红线硬拦截
    const redlineReason = checkComplianceRedline(cleanPrompt);
    if (redlineReason) {
      return {
        kind: 'REDLINE_BLOCKED',
        reply: redlineReason,
        routingChannel: 'COMPLIANCE_GUARD',
        modelVersion: 'iso-iatf-hard-redline',
      };
    }

    const [users, sites, orgs] = await Promise.all([
      this.userRepo.find({ order: { username: 'ASC' } }),
      this.siteRepo.find({ order: { sortOrder: 'ASC' } }),
      this.orgRepo.find({ order: { sortOrder: 'ASC' } }),
    ]);

    const plan = await this.planIntent(cleanPrompt, { users, sites, orgs });

    // B. 未命中工具：输出清晰的使用引导与快捷示例
    if (plan.toolName === 'UNKNOWN') {
      return {
        kind: 'HELP',
        reply:
          '我已接入 QMS-DMS 核心运维能力，但暂未识别您这条指令的具体操作目标。您可以直接这样吩咐我：\n' +
          '• 「查一下系统健康状态和 Redis 情况」\n' +
          '• 「执行一次全库合规巡检，看看有没有复审逾期或引用死链」\n' +
          '• 「校验不可篡改审计链是否完整」\n' +
          '• 「盘点陈明名下有多少文件和过程」\n' +
          '• 「把复审预警天数改成 45 天」\n' +
          '• 「新增一个苏州分厂，编码 SZ」\n' +
          '• 「把陈明名下文件和过程交接给李梅并停用原账号」',
        routingChannel: plan.routingChannel,
        modelVersion: plan.modelVersion,
      };
    }

    // C. 只读诊断与巡检工具：立即自动执行（ADMIN / DCC / QM 全量可用；普通员工仅允许查看自身安全范围或引导提交工单）
    if (READ_ONLY_TOOLS.has(plan.toolName)) {
      if (!this.canRunReadOps(user) && plan.toolName !== 'LIST_OPS_OVERVIEW') {
        return {
          kind: 'PERMISSION_INFO',
          reply: `当前身份（${user.displayName}）为业务使用角色，无权直接调用「${plan.toolName}」系统级巡检诊断。如您有账号权限、厂区开放、部门新增或离职交接需求，直接告诉我，我会自动帮您生成标准运维工单提交给系统管理员一键批复！`,
          routingChannel: plan.routingChannel,
          modelVersion: plan.modelVersion,
        };
      }
      const readData = await this.executeReadTool(plan.toolName, plan.args, users, user);
      return {
        kind: 'READ_RESULT',
        toolName: plan.toolName,
        reply: readData.reply,
        cardType: readData.cardType,
        cardData: readData.cardData,
        routingChannel: plan.routingChannel,
        modelVersion: plan.modelVersion,
      };
    }

    // D. 写操作运维工具：先做真实实体解析 + 预检影响分析，生成「执行计划预览卡 / 运维工单」
    const prepared = await this.prepareWritePlan(plan, { users, sites, orgs }, user);
    if (prepared.validationError) {
      return {
        kind: 'CLARIFY',
        reply: prepared.validationError,
        routingChannel: plan.routingChannel,
        modelVersion: plan.modelVersion,
      };
    }

    const ticketNo = `OPS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const isAdminUser = this.isAdmin(user);

    const ticket = await this.ticketRepo.save(
      this.ticketRepo.create({
        ticketNo,
        requesterId: user.id,
        requesterName: user.displayName,
        requesterDepartment: user.department,
        requesterRoles: user.roles,
        rawPrompt: cleanPrompt,
        toolName: plan.toolName,
        actionTitle: prepared.actionTitle,
        riskLevel: prepared.riskLevel,
        params: prepared.resolvedParams,
        previewSummary: prepared.previewSummary,
        status: 'AWAITING_CONFIRM',
        aiRoutingChannel: plan.routingChannel,
        aiModelVersion: plan.modelVersion,
      }),
    );

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.AI_OPS_TICKET_CREATED,
      targetType: 'OPS_TICKET',
      targetId: ticket.id,
      afterSummary: {
        ticketNo: ticket.ticketNo,
        toolName: ticket.toolName,
        actionTitle: ticket.actionTitle,
        riskLevel: ticket.riskLevel,
        mode: isAdminUser ? 'ADMIN_CONFIRM_PLAN' : 'BUSINESS_DRAFT_TICKET',
      },
    });

    return {
      kind: 'WRITE_PLAN',
      canDirectExecute: isAdminUser,
      reply: isAdminUser
        ? `已为您生成可执行运维计划【${ticket.actionTitle}】。请核对下方影响预览卡片，点击「确认并立即执行」后生效并写入不可篡改审计链。`
        : `已根据您的需求解析为标准运维工单【${ticket.actionTitle}】（${ticket.ticketNo}）。由于写操作仅限系统管理员（ADMIN）落地，请核对下方方案后点击「提交给管理员一键批复」。`,
      ticket,
      routingChannel: plan.routingChannel,
      modelVersion: plan.modelVersion,
    };
  }

  /**
   * 3. 只读工具执行器
   */
  private async executeReadTool(
    toolName: OpsToolName,
    args: Record<string, any>,
    allUsers: User[],
    user: AuthUser,
  ): Promise<{ reply: string; cardType: string; cardData: Record<string, any> }> {
    if (toolName === 'SYSTEM_HEALTH_CHECK') {
      const t0 = Date.now();
      let dbOk = false;
      let dbLatencyMs = 0;
      try {
        await this.dataSource.query('SELECT 1');
        dbOk = true;
        dbLatencyMs = Date.now() - t0;
      } catch {
        dbOk = false;
      }
      const redis = await this.redisService.getHealthInfo();
      const storage = this.storageService.getStorageBackendInfo();
      const mem = process.memoryUsage();
      const cardData = {
        status: dbOk && redis.ok ? 'HEALTHY' : 'DEGRADED',
        env: process.env.NODE_ENV || 'development',
        uptimeMinutes: Math.round(process.uptime() / 60),
        dbType: (process.env.DB_TYPE || 'sqljs').toLowerCase(),
        dbOk,
        dbLatencyMs,
        redisMode: redis.mode,
        redisOk: redis.ok,
        storageMode: storage.mode,
        rssMB: Math.round(mem.rss / 1048576),
        heapUsedMB: Math.round(mem.heapUsed / 1048576),
      };
      return {
        reply: `实时系统健康体检完成：服务状态 ${cardData.status === 'HEALTHY' ? '正常' : '降级'}，数据库 (${cardData.dbType}) 响应 ${dbLatencyMs}ms，缓存模式 ${redis.mode}，对象存储 ${storage.mode}，进程内存 ${cardData.rssMB} MB。`,
        cardType: 'HEALTH',
        cardData,
      };
    }

    if (toolName === 'RUN_COMPLIANCE_PATROL') {
      const report = await this.complianceService.runComplianceScan('MANUAL', user, true);
      return {
        reply: report.notificationSummary,
        cardType: 'PATROL',
        cardData: report,
      };
    }

    if (toolName === 'VERIFY_AUDIT_CHAIN') {
      const [chain, logsRaw] = await Promise.all([
        this.auditService.verifyChain(true),
        this.auditService.query({
          operatorName: args.operatorName,
          docNumber: args.docNumber,
          limit: 8,
        }),
      ]);
      const logs = Array.isArray(logsRaw) ? logsRaw : logsRaw.items;
      return {
        reply: chain.valid
          ? `不可篡改审计追踪全量 SHA-256 哈希链校验通过！共 ${chain.totalRecords} 条存证记录，零篡改。${args.operatorName || args.docNumber ? `已同时为您调出匹配的近期记录 ${logs.length} 条。` : ''}`
          : `警告：审计追踪哈希链校验异常（共 ${chain.totalRecords} 条记录），请立即排查数据库安全！`,
        cardType: 'AUDIT_CHAIN',
        cardData: {
          valid: chain.valid,
          totalRecords: chain.totalRecords,
          filterOperator: args.operatorName || null,
          filterDocNumber: args.docNumber || null,
          recentLogs: logs.slice(0, 6).map((l) => ({
            seqNo: l.seqNo,
            action: l.action,
            operatorName: l.operatorName,
            docNumber: l.docNumber,
            createdAt: l.createdAt,
          })),
        },
      };
    }

    if (toolName === 'INSPECT_USER_ASSETS') {
      const target = findUserInPrompt(String(args.targetName || ''), allUsers);
      if (!target) {
        return {
          reply: `未找到姓名或用户名匹配「${args.targetName}」的系统账号，请确认拼写。`,
          cardType: 'TEXT',
          cardData: {},
        };
      }
      const summary = await this.usersService.getHandoverSummary(target.id);
      return {
        reply: `已盘点 ${target.displayName}（${target.department}）：当前名下负责受控文件 ${summary.ownedFileCount} 份、体系过程 ${summary.ownedProcessCount} 个、待闭环培训 ${summary.pendingTrainingCount} 项，厂区权限为 ${target.authorizedSiteCodes?.length ? target.authorizedSiteCodes.join('/') : '全集团'}。`,
        cardType: 'USER_ASSETS',
        cardData: {
          ...summary,
          roles: target.roles.map((r) => ROLE_LABELS[r] || r),
          authorizedSiteCodes: target.authorizedSiteCodes || [],
        },
      };
    }

    // LIST_OPS_OVERVIEW
    const [sites, orgs, publicCfg] = await Promise.all([
      this.masterDataService.listSites(false),
      this.masterDataService.listOrganizations(false),
      this.settingsService.getPublicConfig(),
    ]);
    return {
      reply: `当前系统共启用 ${sites.length} 个制造厂区、${orgs.length} 个组织部门；复审周期 ${publicCfg.defaultReviewCycleDays} 天，提前预警 ${publicCfg.reviewWarningDays} 天，培训及格线 ${publicCfg.trainingPassScore} 分。`,
      cardType: 'OPS_OVERVIEW',
      cardData: {
        sites: sites.map((s) => ({ code: s.code, name: s.name, isDefault: s.isDefault })),
        organizations: orgs.map((o) => ({ code: o.code, name: o.name })),
        config: publicCfg,
      },
    };
  }

  /**
   * 4. 写操作预检与结构化执行计划构建（绝不盲目落库，先查真实数据算清楚影响范围）
   */
  private async prepareWritePlan(
    plan: ParsedOpsIntent,
    ctx: { users: User[]; sites: QmsSite[]; orgs: QmsOrganization[] },
    operator: AuthUser,
  ): Promise<{
    validationError?: string;
    actionTitle: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
    resolvedParams: Record<string, any>;
    previewSummary: Record<string, any>;
  }> {
    const { toolName, args } = plan;

    if (toolName === 'HANDOVER_USER') {
      const fromUser = findUserInPrompt(String(args.fromName || ''), ctx.users);
      const toUser = findUserInPrompt(
        String(args.toName || ''),
        ctx.users,
        new Set(fromUser ? [fromUser.id] : []),
      );
      if (!fromUser || !toUser) {
        return {
          validationError:
            '请同时说明「原责任人」与「在职接任人」姓名，例如：「把陈明名下所有文件和过程交接给李梅并停用陈明账号」。',
          actionTitle: '',
          riskLevel: 'HIGH',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      if (!toUser.active) {
        return {
          validationError: `接任人 ${toUser.displayName} 当前处于停用状态，请选择在职接任人。`,
          actionTitle: '',
          riskLevel: 'HIGH',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      const deactivateSource = Boolean(args.deactivateSource) && fromUser.username !== 'admin' && fromUser.id !== operator.id;
      const summary = await this.usersService.getHandoverSummary(fromUser.id);
      return {
        actionTitle: `离职/调岗一键交接：${fromUser.displayName} → ${toUser.displayName}${deactivateSource ? '（并停用原账号）' : ''}`,
        riskLevel: 'HIGH',
        resolvedParams: {
          sourceUserId: fromUser.id,
          sourceDisplayName: fromUser.displayName,
          targetUserId: toUser.id,
          targetDisplayName: toUser.displayName,
          deactivateSource,
          reason: args.reason || 'AI 运维机器人受控责任交接',
        },
        previewSummary: {
          原责任人: `${fromUser.displayName} (${fromUser.department})`,
          接任责任人: `${toUser.displayName} (${toUser.department})`,
          将移交受控文件: `${summary.ownedFileCount} 份${summary.ownedFilesSample.length ? `（如 ${summary.ownedFilesSample.slice(0, 3).map((f) => f.docNumber).join('、')}）` : ''}`,
          将移交体系过程: `${summary.ownedProcessCount} 个${summary.ownedProcesses.length ? `（${summary.ownedProcesses.map((p) => p.code).join('、')}）` : ''}`,
          原账号处理: deactivateSource ? '同步停用并即时吊销历史 JWT 会话' : '保持在职状态（岗位调整）',
        },
      };
    }

    if (toolName === 'CREATE_USER') {
      const displayName = String(args.displayName || '').trim();
      const username = String(args.username || `u_${Date.now().toString().slice(-5)}`)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '');
      const department = String(args.department || '质量部').trim();
      const roles: RoleCode[] =
        Array.isArray(args.roles) && args.roles.length
          ? args.roles.filter((r: string) => Object.values(RoleCode).includes(r as RoleCode))
          : [RoleCode.EMPLOYEE];
      const authorizedSiteCodes: string[] = Array.isArray(args.authorizedSiteCodes)
        ? args.authorizedSiteCodes.map((s: string) => String(s).toUpperCase())
        : [];
      const dup = ctx.users.find((u) => u.username === username);
      const finalUsername = dup ? `${username}_${Date.now().toString().slice(-3)}` : username;

      return {
        actionTitle: `新建系统账号：${displayName} (${finalUsername})`,
        riskLevel: roles.includes(RoleCode.ADMIN) ? 'HIGH' : 'MEDIUM',
        resolvedParams: {
          username: finalUsername,
          displayName,
          department,
          jobTitle: args.jobTitle || '质量体系成员',
          roles,
          authorizedSiteCodes,
        },
        previewSummary: {
          登录用户名: finalUsername,
          人员姓名: displayName,
          归属部门: department,
          分配角色: roles.map((r) => ROLE_LABELS[r] || r).join('、'),
          授权厂区范围: authorizedSiteCodes.length ? authorizedSiteCodes.join('、') : '全集团全厂区',
          初始密码策略: '默认 Qms@2026（建议首次登录修改）',
        },
      };
    }

    if (toolName === 'UPDATE_USER_ROLES') {
      const target = findUserInPrompt(String(args.targetName || ''), ctx.users);
      const roles: RoleCode[] = Array.isArray(args.roles)
        ? args.roles.filter((r: string) => Object.values(RoleCode).includes(r as RoleCode))
        : [];
      if (!target || !roles.length) {
        return {
          validationError: '请明确指定目标人员与角色（如：「把张伟的角色改为质量经理」）。',
          actionTitle: '',
          riskLevel: 'HIGH',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      return {
        actionTitle: `变更角色权限：${target.displayName} → ${roles.map((r) => ROLE_LABELS[r]).join('、')}`,
        riskLevel: 'HIGH',
        resolvedParams: { userId: target.id, roles },
        previewSummary: {
          目标账号: `${target.displayName} (${target.username})`,
          原角色: target.roles.map((r) => ROLE_LABELS[r] || r).join('、'),
          新角色: roles.map((r) => ROLE_LABELS[r] || r).join('、'),
        },
      };
    }

    if (toolName === 'UPDATE_USER_SITES') {
      const target = findUserInPrompt(String(args.targetName || ''), ctx.users);
      if (!target) {
        return {
          validationError: '请明确指定需要调整授权厂区的人员姓名（如：「把张伟的授权厂区改为全集团」）。',
          actionTitle: '',
          riskLevel: 'MEDIUM',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      const sites: string[] = Array.isArray(args.authorizedSiteCodes)
        ? args.authorizedSiteCodes.map((s: string) => String(s).toUpperCase()).filter((s: string) => s !== 'ALL')
        : [];
      return {
        actionTitle: `调整厂区权限 (Data Scope)：${target.displayName} → ${sites.length ? sites.join('/') : '全集团'}`,
        riskLevel: 'MEDIUM',
        resolvedParams: { userId: target.id, authorizedSiteCodes: sites },
        previewSummary: {
          目标账号: `${target.displayName} (${target.username})`,
          原授权厂区: target.authorizedSiteCodes?.length ? target.authorizedSiteCodes.join('、') : '全集团',
          新授权厂区: sites.length ? sites.join('、') : '全集团',
        },
      };
    }

    if (toolName === 'TOGGLE_USER_ACTIVE') {
      const target = findUserInPrompt(String(args.targetName || ''), ctx.users);
      if (!target) {
        return {
          validationError: '未识别到需要停用/启用的账号，请提供明确姓名或登录用户名。',
          actionTitle: '',
          riskLevel: 'HIGH',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      if (target.username === 'admin' && !args.active) {
        return {
          validationError: '安全红线拦截：严禁停用主系统管理员 admin。',
          actionTitle: '',
          riskLevel: 'HIGH',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      const active = Boolean(args.active);
      return {
        actionTitle: `${active ? '重新启用' : '停用'}系统账号：${target.displayName} (${target.username})`,
        riskLevel: active ? 'MEDIUM' : 'HIGH',
        resolvedParams: { userId: target.id, active },
        previewSummary: {
          目标账号: `${target.displayName} (${target.department})`,
          当前状态: target.active ? '启用' : '已停用',
          目标状态: active ? '启用' : '停用（同时立即吊销全部历史登录 JWT）',
        },
      };
    }

    if (toolName === 'RESET_USER_PASSWORD') {
      const target = findUserInPrompt(String(args.targetName || ''), ctx.users);
      if (!target) {
        return {
          validationError: '请明确指定需要重置密码的账号姓名（如：「重置张伟的登录密码」）。',
          actionTitle: '',
          riskLevel: 'HIGH',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      const newPassword = String(args.newPassword || 'Qms@2026').trim();
      return {
        actionTitle: `重置账号密码：${target.displayName} (${target.username})`,
        riskLevel: 'HIGH',
        resolvedParams: { userId: target.id, newPassword },
        previewSummary: {
          目标账号: `${target.displayName} (${target.username})`,
          安全措施: '重置后立即吊销该账号旧 JWT 会话，并强制下次登录修改密码',
        },
      };
    }

    if (toolName === 'CREATE_SITE') {
      const code = String(args.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const name = String(args.name || '').trim();
      if (!code || !name) {
        return {
          validationError: '请提供厂区名称与编码（如：「新增苏州分厂，编码 SZ」）。',
          actionTitle: '',
          riskLevel: 'LOW',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      if (ctx.sites.some((s) => s.code === code)) {
        return {
          validationError: `厂区编码「${code}」已存在，请更换其他编码。`,
          actionTitle: '',
          riskLevel: 'LOW',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      return {
        actionTitle: `新增厂区/制造基地：${name} (${code})`,
        riskLevel: 'LOW',
        resolvedParams: { code, name, description: args.description || '' },
        previewSummary: {
          厂区编码: code,
          厂区名称: name,
          生效范围: '创建后即时同步至五段式取号、总览过滤与多厂区权限分配',
        },
      };
    }

    if (toolName === 'CREATE_ORGANIZATION') {
      const name = String(args.name || '').trim();
      const code = String(args.code || `ORG_${Date.now().toString().slice(-4)}`)
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      if (!name) {
        return {
          validationError: '请提供要新增的部门名称（如：「新增新能源质量部」）。',
          actionTitle: '',
          riskLevel: 'LOW',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      return {
        actionTitle: `新增组织部门：${name} (${code})`,
        riskLevel: 'LOW',
        resolvedParams: { code, name },
        previewSummary: {
          部门编码: code,
          部门名称: name,
          生效范围: '创建后即时同步至账号部门下拉与文件归口/分发范围选项',
        },
      };
    }

    if (toolName === 'UPDATE_SETTING') {
      const key = String(args.key || '').trim();
      const value = String(args.value ?? '').trim();
      const def = SETTING_ALIASES.find((s) => s.key === key);
      if (!def || !value) {
        return {
          validationError: '未能识别清晰的参数名或目标值，例如：「把复审预警天数改成 45 天」或「开启机密原件下载拦截」。',
          actionTitle: '',
          riskLevel: 'MEDIUM',
          resolvedParams: {},
          previewSummary: {},
        };
      }
      const currentVal = await this.settingsService.getRawValue(key);
      return {
        actionTitle: `调整系统参数：${def.label} → ${value}`,
        riskLevel: 'MEDIUM',
        resolvedParams: { key, value, label: def.label },
        previewSummary: {
          参数项: `${def.label} (${key})`,
          当前值: currentVal || '(未设置)',
          目标值: value,
        },
      };
    }

    if (toolName === 'SYNC_WECOM_ORG') {
      return {
        actionTitle: '执行企业微信组织通讯录增量同步',
        riskLevel: 'LOW',
        resolvedParams: {},
        previewSummary: {
          执行内容: '拉取企业微信最新在职人员与部门信息并更新至文控账号表',
        },
      };
    }

    if (toolName === 'TEST_NOTIFICATION') {
      return {
        actionTitle: '发送企业微信告警通道连通性测试消息',
        riskLevel: 'LOW',
        resolvedParams: {},
        previewSummary: {
          执行内容: '通过企微文控群机器人 Webhook / 自建应用通道发送测试卡片并记录回执',
        },
      };
    }

    return {
      validationError: '暂不支持该运维指令，请更换描述。',
      actionTitle: '',
      riskLevel: 'LOW',
      resolvedParams: {},
      previewSummary: {},
    };
  }

  /**
   * 5. 非管理员（业务/文控）确认提交工单至管理员待批复队列
   */
  async submitTicket(ticketId: string, user: AuthUser) {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('运维工单不存在');
    if (ticket.requesterId !== user.id && !this.isAdmin(user)) {
      throw new ForbiddenException('无权操作他人的运维工单');
    }
    if (ticket.status !== 'AWAITING_CONFIRM') {
      throw new BadRequestException(`当前工单状态为 ${ticket.status}，无法重复提交`);
    }

    ticket.status = 'PENDING_APPROVAL';
    await this.ticketRepo.save(ticket);

    // 异步推送企微群提醒管理员审批
    this.notificationsService
      .dispatchAlert({
        eventType: 'AI_OPS_TICKET_SUBMITTED',
        title: `新业务运维工单待批复：${ticket.ticketNo}`,
        markdown:
          `> 提报人：${ticket.requesterName}（${ticket.requesterDepartment}）\n` +
          `> 运维任务：**${ticket.actionTitle}**\n` +
          `> 原始指令：${ticket.rawPrompt}\n` +
          `> 请管理员前往「AI 运维机器人」工作台一键批准并自动执行。`,
        operator: user,
        writeAudit: false,
      })
      .catch(() => {});

    return ticket;
  }

  /**
   * 6. 管理员（ADMIN）确认执行自己的计划，或一键批准并自动执行业务提交的运维工单！
   */
  async executeTicket(ticketId: string, decisionNote: string | undefined, admin: AuthUser) {
    if (!this.isAdmin(admin)) {
      throw new ForbiddenException('合规权限拦截：仅系统管理员 (ADMIN) 可执行运维变更操作');
    }

    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('运维工单不存在');
    if (!['AWAITING_CONFIRM', 'PENDING_APPROVAL'].includes(ticket.status)) {
      throw new BadRequestException(`工单 ${ticket.ticketNo} 当前状态为 ${ticket.status}，不可重复执行`);
    }

    const p = ticket.params || {};
    let result: Record<string, any> = {};

    try {
      switch (ticket.toolName as OpsToolName) {
        case 'HANDOVER_USER':
          result = await this.usersService.handoverUserAssets(
            p.sourceUserId,
            {
              targetUserId: p.targetUserId,
              deactivateSource: Boolean(p.deactivateSource),
              reason: p.reason,
            },
            admin,
          );
          break;
        case 'CREATE_USER':
          result = await this.usersService.createUser(
            {
              username: p.username,
              displayName: p.displayName,
              department: p.department,
              jobTitle: p.jobTitle,
              roles: p.roles,
              authorizedSiteCodes: p.authorizedSiteCodes,
            },
            admin,
          );
          break;
        case 'UPDATE_USER_ROLES':
          result = await this.usersService.updateUser(p.userId, { roles: p.roles }, admin);
          break;
        case 'UPDATE_USER_SITES':
          result = await this.usersService.updateUser(
            p.userId,
            { authorizedSiteCodes: p.authorizedSiteCodes },
            admin,
          );
          break;
        case 'TOGGLE_USER_ACTIVE':
          result = await this.usersService.updateUser(p.userId, { active: Boolean(p.active) }, admin);
          break;
        case 'RESET_USER_PASSWORD':
          result = await this.usersService.updateUser(p.userId, { newPassword: p.newPassword }, admin);
          break;
        case 'CREATE_SITE':
          result = await this.masterDataService.createSite(
            { code: p.code, name: p.name, description: p.description },
            admin,
          );
          break;
        case 'CREATE_ORGANIZATION':
          result = await this.masterDataService.createOrganization(
            { code: p.code, name: p.name },
            admin,
          );
          break;
        case 'UPDATE_SETTING':
          result = await this.settingsService.batchUpdate([{ key: p.key, value: p.value }], admin);
          break;
        case 'SYNC_WECOM_ORG':
          result = await this.usersService.syncFromWecom(admin);
          break;
        case 'TEST_NOTIFICATION':
          result = await this.notificationsService.sendTestAlert(admin);
          break;
        default:
          throw new BadRequestException(`不支持的运维执行工具：${ticket.toolName}`);
      }

      ticket.status = 'EXECUTED';
      ticket.approverId = admin.id;
      ticket.approverName = admin.displayName;
      ticket.executedAt = new Date().toISOString();
      ticket.decisionNote = decisionNote?.trim() || '管理员确认通过，AI 运维机器人已自动执行落地';
      ticket.executionResult = result;
      await this.ticketRepo.save(ticket);

      await this.auditService.append({
        operatorId: admin.id,
        operatorName: admin.displayName,
        operatorRoles: admin.roles,
        action: AuditAction.AI_OPS_EXECUTED,
        targetType: 'OPS_TICKET',
        targetId: ticket.id,
        beforeSummary: {
          ticketNo: ticket.ticketNo,
          requesterName: ticket.requesterName,
          rawPrompt: ticket.rawPrompt,
        },
        afterSummary: {
          toolName: ticket.toolName,
          actionTitle: ticket.actionTitle,
          status: 'EXECUTED',
          decisionNote: ticket.decisionNote,
        },
      });

      return ticket;
    } catch (err: any) {
      ticket.status = 'FAILED';
      ticket.approverId = admin.id;
      ticket.approverName = admin.displayName;
      ticket.decisionNote = err?.message || '执行失败';
      await this.ticketRepo.save(ticket);
      throw err;
    }
  }

  /**
   * 7. 管理员驳回业务运维工单
   */
  async rejectTicket(ticketId: string, reason: string | undefined, admin: AuthUser) {
    if (!this.isAdmin(admin)) {
      throw new ForbiddenException('仅系统管理员 (ADMIN) 可驳回运维工单');
    }
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('运维工单不存在');
    if (!['AWAITING_CONFIRM', 'PENDING_APPROVAL'].includes(ticket.status)) {
      throw new BadRequestException(`当前工单状态为 ${ticket.status}，无法驳回`);
    }

    ticket.status = 'REJECTED';
    ticket.approverId = admin.id;
    ticket.approverName = admin.displayName;
    ticket.decisionNote = reason?.trim() || '管理员驳回该运维请求';
    await this.ticketRepo.save(ticket);

    await this.auditService.append({
      operatorId: admin.id,
      operatorName: admin.displayName,
      operatorRoles: admin.roles,
      action: AuditAction.AI_OPS_REJECTED,
      targetType: 'OPS_TICKET',
      targetId: ticket.id,
      afterSummary: {
        ticketNo: ticket.ticketNo,
        actionTitle: ticket.actionTitle,
        reason: ticket.decisionNote,
      },
    });

    return ticket;
  }

  async cancelTicket(ticketId: string, user: AuthUser) {
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('运维工单不存在');
    if (ticket.requesterId !== user.id && !this.isAdmin(user)) {
      throw new ForbiddenException('无权取消他人运维计划');
    }
    if (!['AWAITING_CONFIRM', 'PENDING_APPROVAL'].includes(ticket.status)) {
      throw new BadRequestException('仅待确认/待批复工单可取消');
    }
    ticket.status = 'CANCELLED';
    await this.ticketRepo.save(ticket);
    return ticket;
  }

  async listTickets(user: AuthUser) {
    const isAdminUser = this.isAdmin(user);
    const items = await this.ticketRepo.find({
      where: isAdminUser ? {} : { requesterId: user.id },
      order: { createdAt: 'DESC' },
      take: 60,
    });
    const pendingCount = items.filter((t) => t.status === 'PENDING_APPROVAL').length;
    return { items, pendingCount };
  }
}
