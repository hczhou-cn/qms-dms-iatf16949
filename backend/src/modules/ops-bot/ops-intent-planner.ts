import { QmsOrganization, QmsSite, User } from '../../entities';
import { RoleCode } from '../../common/enums';

export type OpsToolName =
  | 'SYSTEM_HEALTH_CHECK'
  | 'RUN_COMPLIANCE_PATROL'
  | 'VERIFY_AUDIT_CHAIN'
  | 'INSPECT_USER_ASSETS'
  | 'LIST_OPS_OVERVIEW'
  | 'CREATE_USER'
  | 'UPDATE_USER_ROLES'
  | 'UPDATE_USER_SITES'
  | 'TOGGLE_USER_ACTIVE'
  | 'RESET_USER_PASSWORD'
  | 'HANDOVER_USER'
  | 'CREATE_SITE'
  | 'CREATE_ORGANIZATION'
  | 'UPDATE_SETTING'
  | 'SYNC_WECOM_ORG'
  | 'TEST_NOTIFICATION'
  | 'UNKNOWN';

export interface ParsedOpsIntent {
  toolName: OpsToolName;
  args: Record<string, any>;
  explanation: string;
  routingChannel: string;
  modelVersion: string;
}

export const READ_ONLY_TOOLS = new Set<OpsToolName>([
  'SYSTEM_HEALTH_CHECK',
  'RUN_COMPLIANCE_PATROL',
  'VERIFY_AUDIT_CHAIN',
  'INSPECT_USER_ASSETS',
  'LIST_OPS_OVERVIEW',
]);

export const ROLE_SYNONYMS: { regex: RegExp; code: RoleCode }[] = [
  { regex: /系统管理员|超级管理员|\bADMIN\b/i, code: RoleCode.ADMIN },
  { regex: /文控员|文控中心|\bDCC\b|DOC_CONTROLLER/i, code: RoleCode.DOC_CONTROLLER },
  { regex: /质量经理|质量管理者|管代|\bQM\b|QUALITY_MANAGER/i, code: RoleCode.QUALITY_MANAGER },
  { regex: /部门负责人|部门主管|主管|经理|DEPT_MANAGER/i, code: RoleCode.DEPT_MANAGER },
  { regex: /外审员|审核员|AUDITOR/i, code: RoleCode.AUDITOR },
  { regex: /普通员工|员工|操作员|EMPLOYEE/i, code: RoleCode.EMPLOYEE },
];

export const SETTING_ALIASES: {
  key: string;
  label: string;
  valueType: 'number' | 'boolean' | 'string';
  regex: RegExp;
}[] = [
  {
    key: 'review_warning_days',
    label: '复审到期提前预警天数（天）',
    valueType: 'number',
    regex: /复审预警|预警天数|提前预警/,
  },
  {
    key: 'default_review_cycle_days',
    label: '默认文件复审周期（天）',
    valueType: 'number',
    regex: /复审周期|默认复审/,
  },
  {
    key: 'training_due_days',
    label: '默认培训签收期限（天）',
    valueType: 'number',
    regex: /培训期限|培训天数|签收期限/,
  },
  {
    key: 'training_pass_score',
    label: '培训随堂测验及格分数线',
    valueType: 'number',
    regex: /及格线|及格分|合格分|通过分/,
  },
  {
    key: 'block_confidential_raw_download',
    label: '机密/客户图纸禁止非管理人员下载原件',
    valueType: 'boolean',
    regex: /机密.*下载|禁止下载|原件下载|防泄密下载/,
  },
  {
    key: 'enable_demo_role_switch',
    label: '启用演示快捷切换角色入口',
    valueType: 'boolean',
    regex: /演示.*切换|切换角色|演示模式/,
  },
  {
    key: 'notify_on_compliance_patrol',
    label: '每日 08:30 合规巡检自动推送企微日报',
    valueType: 'boolean',
    regex: /巡检.*推送|巡检通知/,
  },
  {
    key: 'notify_on_effective',
    label: '受控文件生效自动推送培训通知',
    valueType: 'boolean',
    regex: /生效.*推送|发布通知/,
  },
  {
    key: 'company_name',
    label: '企业受控抬头名称',
    valueType: 'string',
    regex: /企业抬头|公司名称|抬头名称/,
  },
];

/**
 * 硬编码合规红线拦截器：严禁任何人借由 AI 机器人绕过 ISO 9001 / IATF 16949 合规红线
 */
export function checkComplianceRedline(prompt: string): string | null {
  const p = prompt.trim();
  if (/(?:删除|清空|篡改|修改).*(?:审计日志|审计追踪|audit_log|哈希链)/i.test(p)) {
    return '合规红线拦截（ISO 9001 / IATF 16949）：不可篡改审计追踪（audit_logs）受数据库级触发器与 SHA-256 哈希链双重保护，AI 运维机器人严禁删除、清空或修改任何审计记录。';
  }
  if (/(?:绕过审批|跳过审批|代替.*批准|替.*签字|直接改.*已生效|直接修改.*生效版)/i.test(p)) {
    return '合规红线拦截（SoD 职责分离与只读锁定）：AI 机器人严禁代替人员签字批准或直接修改已生效受控版本，文件修订必须严格走「发起修订新草稿 → 外部审批 → 生效」受控流程。';
  }
  if (/(?:停用|禁用|删除).*(?:主管理员|\badmin\b)/i.test(p)) {
    return '安全红线拦截：系统禁止停用或删除主系统管理员账号 admin，以防系统运维锁死。';
  }
  if (/(?:关闭|取消).*(?:职责分离|SoD|密级隔离|公有云拦截|审计链)/i.test(p)) {
    return '合规红线拦截：SoD 职责分离、机密文件禁止外发公有云 AI、审计不可篡改属于硬编码只读红线，任何参数与运维指令均不可关闭。';
  }
  return null;
}

export function findUserInPrompt(
  prompt: string,
  allUsers: User[],
  excludeIds = new Set<string>(),
): User | null {
  const scored: { u: User; score: number; pos: number }[] = [];
  for (const u of allUsers) {
    if (excludeIds.has(u.id)) continue;
    const baseName = u.displayName.replace(/[（(].*?[）)]/g, '').trim();
    const candidates = [u.displayName, baseName, u.username].filter((s) => s && s.length >= 2);
    for (const c of candidates) {
      const idx = prompt.toLowerCase().indexOf(c.toLowerCase());
      if (idx >= 0) {
        scored.push({ u, score: c.length, pos: idx });
        break;
      }
    }
  }
  if (!scored.length) return null;
  scored.sort((a, b) => a.pos - b.pos || b.score - a.score);
  return scored[0].u;
}

export function findAllUsersInPrompt(prompt: string, allUsers: User[]): User[] {
  const hits: { u: User; pos: number }[] = [];
  for (const u of allUsers) {
    const baseName = u.displayName.replace(/[（(].*?[）)]/g, '').trim();
    const candidates = [u.displayName, baseName, u.username].filter((s) => s && s.length >= 2);
    for (const c of candidates) {
      const idx = prompt.toLowerCase().indexOf(c.toLowerCase());
      if (idx >= 0) {
        hits.push({ u, pos: idx });
        break;
      }
    }
  }
  hits.sort((a, b) => a.pos - b.pos);
  return hits.map((h) => h.u);
}

export function buildOpsPlannerSystemPrompt(context: {
  users: User[];
  sites: QmsSite[];
  orgs: QmsOrganization[];
}): string {
  return `你是 QMS-DMS 质量体系文控系统的资深 AI 智能运维规划器。
请把用户的自然语言运维请求解析为严格的 JSON 工具调用计划：
{"toolName": "<工具名>", "args": { ... }, "explanation": "一句话说明将执行的运维操作"}

可用工具清单（仅允许从中选择）：
- SYSTEM_HEALTH_CHECK: 系统健康/内存/数据库/Redis诊断，args={}
- RUN_COMPLIANCE_PATROL: 执行全库合规巡检（复审逾期/培训/审批/死链），args={}
- VERIFY_AUDIT_CHAIN: 校验不可篡改审计追踪哈希链或查询日志，args={ operatorName?: string, docNumber?: string }
- INSPECT_USER_ASSETS: 盘点指定人员账号权限与名下文件/过程资产，args={ targetName: string }
- LIST_OPS_OVERVIEW: 查询现有厂区、部门与关键系统参数，args={}
- CREATE_USER: 新增系统账号，args={ displayName: string, username?: string, department?: string, jobTitle?: string, roles?: string[], authorizedSiteCodes?: string[] }
- UPDATE_USER_ROLES: 修改已有人员角色，args={ targetName: string, roles: string[] }
- UPDATE_USER_SITES: 修改人员授权厂区范围(Data Scope)，args={ targetName: string, authorizedSiteCodes: string[] }（全集团传[]）
- TOGGLE_USER_ACTIVE: 停用或启用指定账号，args={ targetName: string, active: boolean }
- RESET_USER_PASSWORD: 重置指定账号密码，args={ targetName: string, newPassword?: string }
- HANDOVER_USER: 离职/调岗一键交接名下文件与过程，args={ fromName: string, toName: string, deactivateSource?: boolean, reason?: string }
- CREATE_SITE: 新增厂区/制造基地，args={ code: string, name: string, description?: string }
- CREATE_ORGANIZATION: 新增部门/组织，args={ code?: string, name: string }
- UPDATE_SETTING: 修改系统参数，args={ key: "review_warning_days"|"default_review_cycle_days"|"training_due_days"|"training_pass_score"|"block_confidential_raw_download"|"enable_demo_role_switch"|"notify_on_compliance_patrol"|"notify_on_effective"|"company_name", value: string }
- SYNC_WECOM_ORG: 同步企业微信通讯录，args={}
- TEST_NOTIFICATION: 发送企业微信测试告警推送，args={}
- UNKNOWN: 无法匹配上述运维工具

现有人员参考：${context.users.slice(0, 30).map((u) => `${u.displayName}(${u.username}/${u.department})`).join('、')}
现有厂区参考：${context.sites.map((s) => `${s.code}:${s.name}`).join('、')}
现有部门参考：${context.orgs.map((o) => o.name).join('、')}
可用角色代码：ADMIN, DOC_CONTROLLER, QUALITY_MANAGER, DEPT_MANAGER, AUDITOR, EMPLOYEE`;
}

/**
 * 离线高精度中文运维意图解析引擎（零 API 成本，响应 <5ms，覆盖全部 15 类核心运维操作）
 */
export function planOpsIntentLocally(
  prompt: string,
  context: { users: User[]; sites: QmsSite[]; orgs: QmsOrganization[] },
): ParsedOpsIntent {
  const p = prompt.trim();
  const base = {
    routingChannel: 'LOCAL_OPS_ENGINE',
    modelVersion: 'qms-ops-nlu-v1.0 (本地规则规划器)',
  };

  if (/交接|移交|离职.*转给|转交给/.test(p)) {
    const mentioned = findAllUsersInPrompt(p, context.users);
    return {
      ...base,
      toolName: 'HANDOVER_USER',
      args: {
        fromName: mentioned[0]?.displayName || '',
        toName: mentioned[1]?.displayName || '',
        deactivateSource: /停用|离职|禁用/.test(p),
        reason: p.slice(0, 120),
      },
      explanation: '识别为员工离职/调岗受控资产一键交接任务',
    };
  }

  if (/(?:新增|添加|创建|增加).*(?:厂区|分厂|基地|工厂)/.test(p)) {
    const codeMatch = p.match(/(?:编码|代码|代号|前缀|编号)[\s:：为是]*([A-Za-z0-9]{2,8})/i) || p.match(/\b([A-Z]{2,6}\d?)\b/);
    const nameMatch =
      p.match(/(?:新增|添加|创建|增加)(?:一个|个)?([\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:厂区|分厂|基地|工厂))/) ||
      p.match(/(?:名称|叫|名为)[\s:：为是]*([\u4e00-\u9fa5A-Za-z0-9]{2,20})/);
    const name = nameMatch?.[1]?.trim() || '新制造分厂';
    const code = (codeMatch?.[1] || `PL${context.sites.length + 1}`).toUpperCase();
    return {
      ...base,
      toolName: 'CREATE_SITE',
      args: { code, name, description: `由 AI 运维机器人按指令创建：${p.slice(0, 80)}` },
      explanation: `识别为新增厂区主数据：${name} (${code})`,
    };
  }

  if (/(?:新增|添加|创建|增加).*(?:部门|组织|中心|车间)/.test(p) && !/账号|用户|同事|员工/.test(p)) {
    const nameMatch =
      p.match(/(?:新增|添加|创建|增加)(?:一个|个)?([\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:部|部门|中心|车间|科|组))/) ||
      p.match(/(?:名称|叫|名为)[\s:：为是]*([\u4e00-\u9fa5A-Za-z0-9]{2,20})/);
    const codeMatch = p.match(/(?:编码|代码)[\s:：为是]*([A-Za-z0-9_-]{2,12})/i);
    const name = nameMatch?.[1]?.trim() || '新业务部门';
    const code = (codeMatch?.[1] || `DEPT_${Date.now().toString().slice(-4)}`).toUpperCase();
    return {
      ...base,
      toolName: 'CREATE_ORGANIZATION',
      args: { code, name },
      explanation: `识别为新增组织部门主数据：${name} (${code})`,
    };
  }

  if (/(?:新建|新增|创建|开通|开一个|建个|加个).*(?:账号|用户|账户|同事|员工)/.test(p)) {
    const dept = context.orgs.find((o) => p.includes(o.name))?.name || '质量部';
    const roles = ROLE_SYNONYMS.filter((r) => r.regex.test(p)).map((r) => r.code);
    const siteMatches = context.sites
      .filter((s) => p.toUpperCase().includes(s.code) || p.includes(s.name))
      .map((s) => s.code);
    const nameMatch =
      p.match(/(?:同事|员工|人员|给|为|姓名|叫)[\s:：]*([\u4e00-\u9fa5]{2,4})/) ||
      p.match(/([\u4e00-\u9fa5]{2,4})(?:建|开|新增|创建)/);
    const usernameMatch = p.match(/(?:用户名|登录名|账号名|account)[\s:：为是]*([a-zA-Z0-9_.-]{3,32})/i);
    const displayName = (nameMatch?.[1] || '新员工').replace(/^(质量部|生产部|工程|新|一个)/, '') || '新员工';
    const username = usernameMatch?.[1] || `u_${Date.now().toString().slice(-5)}`;
    return {
      ...base,
      toolName: 'CREATE_USER',
      args: {
        displayName,
        username,
        department: dept,
        roles: roles.length ? roles : [RoleCode.EMPLOYEE],
        authorizedSiteCodes: /全集团|全厂区/.test(p) ? [] : siteMatches,
      },
      explanation: `识别为新建账号「${displayName}」并分配角色与厂区权限`,
    };
  }

  if (/(?:授权厂区|厂区权限|厂区范围|Data\s*Scope|开放.*厂区|限制.*厂区|改为全集团|改成全集团)/i.test(p)) {
    const target = findUserInPrompt(p, context.users);
    const isAll = /全集团|全部厂区|所有厂区|不限厂区/.test(p);
    const matchedSites = context.sites
      .filter((s) => p.toUpperCase().includes(s.code) || p.includes(s.name))
      .map((s) => s.code);
    return {
      ...base,
      toolName: 'UPDATE_USER_SITES',
      args: {
        targetName: target?.displayName || '',
        authorizedSiteCodes: isAll ? [] : matchedSites,
      },
      explanation: '识别为调整账号多厂区数据权限范围 (Data Scope)',
    };
  }

  if (/(?:角色|权限).*(?:改|调|设为|分配|赋予|添加|升级)|(?:设为|分配|升级为).*(?:管理员|文控员|质量经理|部门负责人|外审员|普通员工)/.test(p)) {
    const target = findUserInPrompt(p, context.users);
    const roles = ROLE_SYNONYMS.filter((r) => r.regex.test(p)).map((r) => r.code);
    return {
      ...base,
      toolName: 'UPDATE_USER_ROLES',
      args: { targetName: target?.displayName || '', roles },
      explanation: '识别为变更人员 RBAC 角色权限',
    };
  }

  if (/重置.*密码|改.*初始密码|密码重置/.test(p)) {
    const target = findUserInPrompt(p, context.users);
    const pwdMatch = p.match(/(?:为|成|设为)[\s:：]*([A-Za-z0-9!@#$%^&*_.-]{8,32})/);
    return {
      ...base,
      toolName: 'RESET_USER_PASSWORD',
      args: { targetName: target?.displayName || '', newPassword: pwdMatch?.[1] || 'Qms@2026' },
      explanation: '识别为管理员重置账号密码（重置后旧会话自动吊销且首次登录须改密）',
    };
  }

  if (/(?:停用|禁用|冻结|重新启用|启用|解冻).*(?:账号|账户|用户)?/.test(p) && findUserInPrompt(p, context.users)) {
    const target = findUserInPrompt(p, context.users);
    const enable = /启用|恢复|解冻|激活/.test(p) && !/停用|禁用|冻结/.test(p);
    return {
      ...base,
      toolName: 'TOGGLE_USER_ACTIVE',
      args: { targetName: target?.displayName || '', active: enable },
      explanation: `识别为${enable ? '重新启用' : '停用'}指定系统账号`,
    };
  }

  for (const st of SETTING_ALIASES) {
    if (st.regex.test(p) && /(?:改|调|设|开启|打开|启用|关闭|禁用|修改)/.test(p)) {
      let value = '';
      if (st.valueType === 'number') {
        const num = p.match(/\d+/);
        value = num ? num[0] : '';
      } else if (st.valueType === 'boolean') {
        value = /关闭|禁用|停用|取消/.test(p) ? 'false' : 'true';
      } else {
        const valMatch = p.match(/(?:改为|改成|设为|修改为)[\s:：]*["“]?([^"”\n]{2,60})["”]?/);
        value = valMatch?.[1]?.trim() || '';
      }
      return {
        ...base,
        toolName: 'UPDATE_SETTING',
        args: { key: st.key, label: st.label, value },
        explanation: `识别为调整系统参数「${st.label}」`,
      };
    }
  }

  if (/同步.*(?:企微|企业微信|通讯录|组织架构)/.test(p)) {
    return { ...base, toolName: 'SYNC_WECOM_ORG', args: {}, explanation: '识别为执行企业微信通讯录增量同步' };
  }
  if (/(?:测试|发一条|发送).*(?:企微|告警|推送|通知|机器人)/.test(p)) {
    return { ...base, toolName: 'TEST_NOTIFICATION', args: {}, explanation: '识别为发送企业微信告警通道连通性测试消息' };
  }
  if (/健康|体检|状态|内存|Redis|数据库|延迟|运行情况|探针/i.test(p)) {
    return { ...base, toolName: 'SYSTEM_HEALTH_CHECK', args: {}, explanation: '执行实时生产环境健康探针体检' };
  }
  if (/合规巡检|巡检|逾期|死链|待闭环|风险扫描|扫一下/.test(p)) {
    return { ...base, toolName: 'RUN_COMPLIANCE_PATROL', args: {}, explanation: '执行全库质量体系合规巡检（复审逾期/培训/审批/引用死链/审计链）' };
  }
  if (/审计链|防篡改|哈希链|审计日志|审计记录|操作记录/.test(p)) {
    const target = findUserInPrompt(p, context.users);
    const docMatch = p.match(/\b[A-Z]{2,4}-[A-Z]{2,4}-[A-Z0-9]{2,6}-\d{2,5}\b/i);
    return {
      ...base,
      toolName: 'VERIFY_AUDIT_CHAIN',
      args: {
        operatorName: target?.displayName?.replace(/[（(].*?[）)]/g, '').trim() || undefined,
        docNumber: docMatch?.[0]?.toUpperCase() || undefined,
      },
      explanation: '执行不可篡改审计追踪 SHA-256 全量哈希链核验与检索',
    };
  }
  if (/(?:盘点|名下|负责.*文件|资产|账号信息|权限情况)/.test(p) || (findUserInPrompt(p, context.users) && /查|看/.test(p))) {
    const target = findUserInPrompt(p, context.users);
    if (target) {
      return {
        ...base,
        toolName: 'INSPECT_USER_ASSETS',
        args: { targetName: target.displayName },
        explanation: `盘点 ${target.displayName} 的权限范围、名下受控文件与过程资产`,
      };
    }
  }
  if (/有哪些厂区|厂区清单|部门清单|系统参数|当前配置|主数据/.test(p)) {
    return { ...base, toolName: 'LIST_OPS_OVERVIEW', args: {}, explanation: '查询当前厂区分布、组织部门与关键合规参数现状' };
  }

  return {
    ...base,
    toolName: 'UNKNOWN',
    args: {},
    explanation: '未精确匹配内置运维工具，请说明具体运维目标（如健康体检、合规巡检、新增厂区、修改预警天数、离职交接或账号权限调整）',
  };
}
