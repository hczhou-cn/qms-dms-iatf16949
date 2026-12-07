import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemSetting } from '../../entities';
import { AuditAction } from '../../common/enums';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { AuthUser } from '../../common/decorators';
import { decryptSecret, encryptSecret } from '../../common/utils/crypto.util';
import {
  ControlledStampConfig,
  DEFAULT_CONTROLLED_STAMP_CONFIG,
  normalizeStampConfig,
  renderControlledStampPng,
} from '../../common/utils/controlled-stamp.util';

const DEFAULT_SETTINGS: Partial<SystemSetting>[] = [
  // 1. 企业与文控基础参数
  {
    key: 'company_name',
    category: 'ORG',
    label: '企业受控抬头名称',
    value: '精工汽车零部件制造有限公司',
    valueType: 'string',
    description: '显示于质量体系驾驶舱总览图、Word 受控模板页眉及 A4 受控原件抬头',
    isReadOnly: false,
  },
  {
    key: 'system_subtitle',
    category: 'ORG',
    label: '文控中心副标题',
    value: 'IATF 16949:2016 & ISO 9001:2015 质量体系文件文控中心',
    valueType: 'string',
    description: '显示于系统顶栏及外审总览报告抬头',
    isReadOnly: false,
  },
  {
    key: 'default_site_code',
    category: 'ORG',
    label: '默认主厂区编码前缀',
    value: 'HQ',
    valueType: 'string',
    description: '新建五段式受控文件时默认选中的厂区代码（更多厂区请在「主数据管理 → 厂区分布」维护）',
    isReadOnly: false,
  },

  // 2. 复审与培训合规参数
  {
    key: 'enable_demo_role_switch',
    category: 'COMPLIANCE',
    label: '启用演示快捷切换角色入口',
    value: 'true',
    valueType: 'boolean',
    description: '试运行/演示期间可开启右上角与登录页一键切换角色；正式上线生产环境建议关闭，仅保留真实账号/企微登录',
    isReadOnly: false,
  },
  {
    key: 'block_confidential_raw_download',
    category: 'COMPLIANCE',
    label: '机密/客户图纸禁止非管理人员下载原件',
    value: 'true',
    valueType: 'boolean',
    description: '开启后，机密/客户图纸/IATF特殊特性附件仅允许在线带服务端动态水印浏览，禁止普通账号下载本地副本',
    isReadOnly: false,
  },
  {
    key: 'default_review_cycle_days',
    category: 'COMPLIANCE',
    label: '默认文件复审周期（天）',
    value: '365',
    valueType: 'number',
    description: '新文件生效后自动计算的下次复审间隔天数（ISO/IATF 常规为 365 天）',
    isReadOnly: false,
  },
  {
    key: 'review_warning_days',
    category: 'COMPLIANCE',
    label: '复审到期提前预警天数（天）',
    value: '30',
    valueType: 'number',
    description: '距复审日小于等于该天数时橙色提醒，逾期后整行标红',
    isReadOnly: false,
  },
  {
    key: 'training_due_days',
    category: 'COMPLIANCE',
    label: '默认培训签收期限（天）',
    value: '7',
    valueType: 'number',
    description: '文件升版生效后，分发范围员工完成阅读确认/考核的默认宽限天数',
    isReadOnly: false,
  },
  {
    key: 'training_pass_score',
    category: 'COMPLIANCE',
    label: '培训随堂测验及格分数线',
    value: '80',
    valueType: 'number',
    description: '启用培训考核时，达到该分数（满分100）方可记为“已通过”',
    isReadOnly: false,
  },
  {
    key: 'redline_sod_enforced',
    category: 'COMPLIANCE',
    label: '合规红线：批准人禁止为起草人 (SoD)',
    value: 'true',
    valueType: 'boolean',
    description: 'ISO/IATF 强制红线，已写入后端核心代码，禁止通过参数关闭',
    isReadOnly: true,
  },
  {
    key: 'redline_audit_append_only',
    category: 'COMPLIANCE',
    label: '合规红线：审计追踪不可篡改哈希链',
    value: 'true',
    valueType: 'boolean',
    description: '只追加不修改，SHA-256 哈希链实时防篡改校验，禁止关闭',
    isReadOnly: true,
  },

  // 3. 企微与审批流模式参数
  {
    key: 'approval_workflow_mode',
    category: 'INTEGRATION',
    label: '审批流运行模式（系统内置 / 企业 OA 打通）',
    value: 'EXTERNAL_OA',
    valueType: 'select',
    options: ['EXTERNAL_OA', 'INTERNAL_QMS'],
    description: '控制受控文件审批通道：EXTERNAL_OA=推送至企业 OA/企微审批并同步回调；INTERNAL_QMS=启用 QMS-DMS 系统内置 7 步站内审批流。两种模式状态与结果均实时同步至「审批状态查询」台账',
    isReadOnly: false,
  },
  {
    key: 'wecom_corp_id',
    category: 'INTEGRATION',
    label: '企业微信 CorpID',
    value: '',
    valueType: 'string',
    description: '配置后登录页自动启用真实企业微信扫码认证与组织同步',
    isReadOnly: false,
  },
  {
    key: 'wecom_agent_id',
    category: 'INTEGRATION',
    label: '企业微信自建应用 AgentID',
    value: '1000001',
    valueType: 'string',
    description: '企业微信管理后台自建文控应用的 AgentId',
    isReadOnly: false,
  },
  {
    key: 'default_approval_system',
    category: 'INTEGRATION',
    label: '默认外部审批接入模式',
    value: 'WECOM_APPROVAL',
    valueType: 'select',
    options: ['MANUAL_BRIDGE', 'WECOM_APPROVAL', 'EXTERNAL_OA_WEBHOOK'],
    description: '提交评审时默认关联的外部审批系统通道',
    isReadOnly: false,
  },
  {
    key: 'webhook_strict_hmac',
    category: 'INTEGRATION',
    label: '外部审批 Webhook 强制 HMAC 验签',
    value: 'false',
    valueType: 'boolean',
    description: '生产环境建议开启，要求外部回调必须携带合法 X-QMS-Signature 签名头',
    isReadOnly: false,
  },
  {
    key: 'external_approval_push_url',
    category: 'INTEGRATION',
    label: '企业内部审批系统发起推送 Webhook URL',
    value: '',
    valueType: 'string',
    description: '配置后，本系统提交评审时将自动把 7 步审批人员配置、主文件与附带四阶表单信息实时推送至企业 OA/企微审批系统发起流程；留空则使用过渡桥接模式',
    isReadOnly: false,
  },
  {
    key: 'wecom_robot_webhook_url',
    category: 'INTEGRATION',
    label: '企业微信文控群机器人 Webhook（密文存储）',
    value: '',
    valueType: 'password',
    description: '配置企微群机器人 Webhook 地址后，每日合规巡检日报、复审逾期告警与新文件发布通知将自动推送至质量/文控群',
    isReadOnly: false,
  },
  {
    key: 'notify_on_compliance_patrol',
    category: 'INTEGRATION',
    label: '每日 08:30 合规巡检自动推送企微日报',
    value: 'true',
    valueType: 'boolean',
    description: '开启后，每日定时巡检完成时自动通过企微群机器人/应用消息推送逾期复审、待闭环培训与审批挂起汇总',
    isReadOnly: false,
  },
  {
    key: 'notify_on_effective',
    category: 'INTEGRATION',
    label: '受控文件生效自动推送培训通知',
    value: 'true',
    valueType: 'boolean',
    description: '开启后，文件正式发布生效并生成培训任务时自动通知责任群/企微用户及时完成阅读签收',
    isReadOnly: false,
  },

  // 4. AI 密级隔离与模型参数（支持国内外主流大模型：Google Gemini / OpenAI / Claude / DeepSeek / 通义千问等）
  {
    key: 'cn_llm_api_base_url',
    category: 'AI',
    label: '云端大模型 API 地址（自动适配 Gemini / OpenAI / Claude / 国产模型）',
    value: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    valueType: 'string',
    description: '支持 Google Gemini（原生 /v1beta 或 /v1beta/openai）、OpenAI、Anthropic Claude、DeepSeek、通义千问、智谱、Kimi、OpenRouter 及中转地址；仅用于公开/内部级普通体系文件',
    isReadOnly: false,
  },
  {
    key: 'cn_llm_api_key',
    category: 'AI',
    label: '云端大模型 API Key（AES-256 密文存储）',
    value: '',
    valueType: 'password',
    description: '支持 Google AI Studio (AIza...)、OpenAI / DeepSeek / 阿里云 (sk-...) 等密钥；保存后立即生效，审计自动脱敏；留空则使用免费本地引擎',
    isReadOnly: false,
  },
  {
    key: 'cn_llm_model',
    category: 'AI',
    label: '云端大模型名称',
    value: 'qwen-plus',
    valueType: 'string',
    description: '如 gemini-2.5-flash / gemini-2.5-pro / gpt-4o-mini / claude-3-5-sonnet-latest / deepseek-chat / qwen-plus',
    isReadOnly: false,
  },
  {
    key: 'local_ollama_url',
    category: 'AI',
    label: '内网私有 Ollama 服务地址',
    value: '',
    valueType: 'string',
    description: '可选内网部署（如 http://127.0.0.1:11434），用于保密/客户图纸级文件离线分析与问答',
    isReadOnly: false,
  },
  {
    key: 'local_ollama_model',
    category: 'AI',
    label: '内网私有 Ollama 模型名称',
    value: 'qwen2.5:7b',
    valueType: 'string',
    description: '配合上方内网 Ollama 服务地址使用（如 qwen2.5:7b / deepseek-r1:8b）',
    isReadOnly: false,
  },
  {
    key: 'redline_confidential_block_cloud',
    category: 'AI',
    label: '合规红线：机密/客户图纸/IATF特殊特性严禁外发公有云 AI',
    value: 'true',
    valueType: 'boolean',
    description: '硬编码密级隔离红线，任何情况下禁止通过后台参数放行',
    isReadOnly: true,
  },
  // 5. 受控印章可视化配置（JSON）
  {
    key: 'controlled_stamp_config',
    category: 'STAMP',
    label: '受控文件电子印章样式配置',
    value: JSON.stringify(DEFAULT_CONTROLLED_STAMP_CONFIG),
    valueType: 'string',
    description: '控制 Word/PDF 导出及站内 A4 预览的受控红章造型、文案、颜色、角度与动态字段',
    isReadOnly: false,
  },
];

@Injectable()
export class SettingsService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(SystemSetting)
    private readonly settingRepo: Repository<SystemSetting>,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
  ) {}

  private maskSecret(raw?: string | null): string {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (s.length <= 8) return '****';
    return `${s.slice(0, 4)}****${s.slice(-4)}`;
  }

  async onApplicationBootstrap() {
    // 清理已被「主数据管理 → 厂区分布」取代的旧版冗余参数
    await this.settingRepo.delete({ key: 'extra_sites_csv' });
    for (const item of DEFAULT_SETTINGS) {
      const exists = await this.settingRepo.findOne({ where: { key: item.key } });
      if (!exists) {
        await this.settingRepo.save(this.settingRepo.create(item));
      } else if (
        ['cn_llm_api_base_url', 'cn_llm_api_key', 'cn_llm_model'].includes(item.key!) &&
        (exists.label !== item.label || exists.description !== item.description)
      ) {
        // 同步更新云端大模型文案（不覆盖用户已填写的 value）
        exists.label = item.label!;
        exists.description = item.description!;
        await this.settingRepo.save(exists);
      }
    }
  }

  async listAll() {
    const rows = await this.settingRepo.find({ order: { category: 'ASC', key: 'ASC' } });
    return rows
      .filter((r) => r.key !== 'controlled_stamp_config')
      .map((r) => {
        if (r.valueType === 'password') {
          const plain = decryptSecret(r.value);
          return {
            ...r,
            hasSecret: Boolean(plain),
            value: this.maskSecret(plain),
          };
        }
        return r;
      });
  }

  async getMap(): Promise<Record<string, string>> {
    const rows = await this.settingRepo.find();
    const map: Record<string, string> = {};
    for (const r of rows) map[r.key] = r.value;
    return map;
  }

  /**
   * 读取单个参数明文值（若为 password 密文类型则自动执行 AES-256-GCM 解密）
   */
  async getRawValue(key: string): Promise<string> {
    const row = await this.settingRepo.findOne({ where: { key } });
    if (!row || !row.value) return '';
    return row.valueType === 'password' ? decryptSecret(row.value) : row.value;
  }

  /**
   * 仅供后端 AiService 内部调用，实时读取数据库配置并解密 AES-256-GCM 密钥（优先级高于环境变量 .env）
   */
  async getAiRuntimeConfig() {
    const map = await this.getMap();
    const decryptedKey = decryptSecret(map['cn_llm_api_key']);
    return {
      cnApiUrl: (map['cn_llm_api_base_url'] || process.env.CN_LLM_API_BASE_URL || '').trim(),
      cnApiKey: (decryptedKey || process.env.CN_LLM_API_KEY || '').trim(),
      cnModel: (map['cn_llm_model'] || process.env.CN_LLM_MODEL || 'qwen-plus').trim(),
      ollamaUrl: (map['local_ollama_url'] || process.env.LOCAL_OLLAMA_URL || '').trim(),
      ollamaModel: (map['local_ollama_model'] || process.env.LOCAL_OLLAMA_MODEL || 'qwen2.5:7b').trim(),
    };
  }

  async getStampConfig(): Promise<ControlledStampConfig> {
    const row = await this.settingRepo.findOne({
      where: { key: 'controlled_stamp_config' },
    });
    if (!row?.value) return { ...DEFAULT_CONTROLLED_STAMP_CONFIG };
    try {
      return normalizeStampConfig(JSON.parse(row.value));
    } catch {
      return { ...DEFAULT_CONTROLLED_STAMP_CONFIG };
    }
  }

  private async saveStampConfigInternal(
    next: ControlledStampConfig,
    before: ControlledStampConfig,
    operator: AuthUser,
    actionNote?: string,
  ): Promise<ControlledStampConfig> {
    let row = await this.settingRepo.findOne({
      where: { key: 'controlled_stamp_config' },
    });
    const serialized = JSON.stringify(next);
    if (!row) {
      row = this.settingRepo.create({
        key: 'controlled_stamp_config',
        category: 'STAMP',
        label: '受控文件电子印章样式配置',
        value: serialized,
        valueType: 'string',
        description: '控制 Word/PDF 导出及站内 A4 预览的受控红章造型、文案、颜色、角度与动态字段',
        isReadOnly: false,
        updatedByName: operator.displayName,
      });
    } else {
      row.value = serialized;
      row.updatedByName = operator.displayName;
    }
    await this.settingRepo.save(row);

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.SYSTEM_SETTING_UPDATED,
      targetType: 'CONTROLLED_STAMP',
      targetId: 'controlled_stamp_config',
      beforeSummary: {
        shape: before.shape,
        enabled: before.enabled,
        effectiveTitle: before.effectiveTitle,
        effectiveColor: before.effectiveColor,
        useCustomImage: before.useCustomImage,
      },
      afterSummary: {
        actionNote: actionNote || '更新受控印章样式配置',
        shape: next.shape,
        enabled: next.enabled,
        applyToDocx: next.applyToDocx,
        applyToPdf: next.applyToPdf,
        effectiveTitle: next.effectiveTitle,
        effectiveColor: next.effectiveColor,
        useCustomImage: next.useCustomImage,
      },
    });
    return next;
  }

  async updateStampConfig(
    patch: Partial<ControlledStampConfig>,
    operator: AuthUser,
  ): Promise<ControlledStampConfig> {
    const current = await this.getStampConfig();
    const merged = normalizeStampConfig({
      ...current,
      ...patch,
      // 防止通过 JSON patch 伪造图片存储路径，图片路径只允许由上传/清除接口变更
      customEffectiveImageKey: current.customEffectiveImageKey,
      customObsoleteImageKey: current.customObsoleteImageKey,
    });
    return this.saveStampConfigInternal(merged, current, operator, '更新受控印章配置');
  }

  async resetStampConfig(operator: AuthUser): Promise<ControlledStampConfig> {
    const current = await this.getStampConfig();
    const fresh = { ...DEFAULT_CONTROLLED_STAMP_CONFIG };
    return this.saveStampConfigInternal(fresh, current, operator, '恢复默认受控印章样式');
  }

  async uploadStampImage(
    kind: 'effective' | 'obsolete',
    file: Express.Multer.File,
    operator: AuthUser,
  ): Promise<ControlledStampConfig> {
    if (!['effective', 'obsolete'].includes(kind)) {
      throw new BadRequestException('印章类型仅支持 effective（有效章）或 obsolete（作废章）');
    }
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('请上传透明背景 PNG 印章图片');
    }
    // 魔数校验：严格要求 PNG (89 50 4E 47) 以保证 Word/PDF 透明叠加无白底
    const isPng =
      file.buffer.length >= 8 &&
      file.buffer[0] === 0x89 &&
      file.buffer[1] === 0x50 &&
      file.buffer[2] === 0x4e &&
      file.buffer[3] === 0x47;
    if (!isPng) {
      throw new BadRequestException('受控印章图片仅支持 PNG 格式（建议使用透明背景 PNG 以获得真实盖章叠加效果）');
    }

    const stored = await this.storageService.putObject(
      file.buffer,
      file.originalname || `stamp-${kind}.png`,
      'image/png',
      'stamp-images',
    );

    const current = await this.getStampConfig();
    const next: ControlledStampConfig = {
      ...current,
      useCustomImage: true,
      ...(kind === 'effective'
        ? { customEffectiveImageKey: stored.storageKey }
        : { customObsoleteImageKey: stored.storageKey }),
    };
    return this.saveStampConfigInternal(
      next,
      current,
      operator,
      `上传自定义${kind === 'effective' ? '有效受控章' : '作废章'} PNG 图片`,
    );
  }

  async clearStampImage(
    kind: 'effective' | 'obsolete',
    operator: AuthUser,
  ): Promise<ControlledStampConfig> {
    if (!['effective', 'obsolete'].includes(kind)) {
      throw new BadRequestException('印章类型仅支持 effective 或 obsolete');
    }
    const current = await this.getStampConfig();
    const next: ControlledStampConfig = {
      ...current,
      ...(kind === 'effective'
        ? { customEffectiveImageKey: null }
        : { customObsoleteImageKey: null }),
    };
    if (!next.customEffectiveImageKey && !next.customObsoleteImageKey) {
      next.useCustomImage = false;
    }
    return this.saveStampConfigInternal(
      next,
      current,
      operator,
      `清除自定义${kind === 'effective' ? '有效受控章' : '作废章'}图片`,
    );
  }

  async getStampImage(storageKey: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const clean = String(storageKey || '').replace(/^\/+/, '');
    if (!clean.startsWith('stamp-images/') || clean.includes('..')) {
      throw new ForbiddenException('非法印章图片访问路径');
    }
    const buffer = await this.storageService.getObject(clean);
    if (!buffer) throw new NotFoundException('印章图片不存在');
    return { buffer, mimeType: 'image/png' };
  }

  async renderPreviewPng(dto: any): Promise<Buffer> {
    const current = await this.getStampConfig();
    const previewCfg = normalizeStampConfig({
      ...current,
      ...dto,
      customEffectiveImageKey: current.customEffectiveImageKey,
      customObsoleteImageKey: current.customObsoleteImageKey,
    });
    const status = dto?.status || 'EFFECTIVE';
    const isObsolete = status === 'OBSOLETE';
    const imgKey = previewCfg.useCustomImage
      ? isObsolete
        ? previewCfg.customObsoleteImageKey
        : previewCfg.customEffectiveImageKey
      : null;
    const customBuf = imgKey ? await this.storageService.getObject(imgKey) : null;
    const pub = await this.getPublicConfig();

    const { pngBuffer } = renderControlledStampPng(
      previewCfg,
      {
        docNumber: dto?.docNumber || 'HQ-QP-COP02-01',
        versionNo: dto?.versionNo || 'V2.0',
        status,
        dateText: dto?.dateText || new Date().toISOString().slice(0, 10),
        companyName: pub.companyName,
      },
      customBuf,
    );
    return pngBuffer;
  }

  async getPublicConfig() {
    const map = await this.getMap();
    let stampConfig = { ...DEFAULT_CONTROLLED_STAMP_CONFIG };
    if (map['controlled_stamp_config']) {
      try {
        stampConfig = normalizeStampConfig(JSON.parse(map['controlled_stamp_config']));
      } catch {
        stampConfig = { ...DEFAULT_CONTROLLED_STAMP_CONFIG };
      }
    }
    return {
      companyName: map['company_name'] || '精工汽车零部件制造有限公司',
      systemSubtitle:
        map['system_subtitle'] ||
        'IATF 16949:2016 & ISO 9001:2015 质量体系文件文控中心',
      defaultSiteCode: map['default_site_code'] || 'HQ',
      reviewWarningDays: parseInt(map['review_warning_days'] || '30', 10),
      defaultReviewCycleDays: parseInt(map['default_review_cycle_days'] || '365', 10),
      trainingPassScore: parseInt(map['training_pass_score'] || '80', 10),
      approvalWorkflowMode:
        map['approval_workflow_mode'] === 'INTERNAL_QMS' ? 'INTERNAL_QMS' : 'EXTERNAL_OA',
      defaultApprovalSystem: map['default_approval_system'] || 'WECOM_APPROVAL',
      enableDemoRoleSwitch: map['enable_demo_role_switch'] !== 'false',
      stampConfig,
    };
  }

  async batchUpdate(
    items: { key: string; value: string | number | boolean }[],
    operator: AuthUser,
  ) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('参数列表不能为空');
    }

    const changedBefore: Record<string, string> = {};
    const changedAfter: Record<string, string> = {};

    for (const it of items) {
      const existing = await this.settingRepo.findOne({ where: { key: it.key } });
      if (!existing) continue;
      let newVal = String(it.value ?? '').trim();
      if (existing.isReadOnly) {
        if (newVal !== existing.value) {
          throw new BadRequestException(
            `合规红线锁定：参数「${existing.label}」不可修改或关闭`,
          );
        }
        continue;
      }

      if (existing.valueType === 'password') {
        const oldPlain = decryptSecret(existing.value);
        // 明确清空密钥
        if (newVal === '__CLEAR__') {
          newVal = '';
        } else if (newVal.includes('****') || newVal === this.maskSecret(oldPlain)) {
          // 保持原有脱敏占位未修改，跳过
          continue;
        }
        if (oldPlain !== newVal) {
          changedBefore[existing.key] = this.maskSecret(oldPlain) || '(未配置)';
          changedAfter[existing.key] = this.maskSecret(newVal) || '(已清空)';
          // 采用 AES-256-GCM 静态加密入库，数据库层面不落明文密钥
          existing.value = newVal ? encryptSecret(newVal) : '';
          existing.updatedByName = operator.displayName;
          await this.settingRepo.save(existing);
        }
        continue;
      }

      if (existing.value !== newVal) {
        changedBefore[existing.key] = existing.value;
        changedAfter[existing.key] = newVal;
        existing.value = newVal;
        existing.updatedByName = operator.displayName;
        await this.settingRepo.save(existing);
      }
    }

    const changedCount = Object.keys(changedAfter).length;
    if (changedCount > 0) {
      await this.auditService.append({
        operatorId: operator.id,
        operatorName: operator.displayName,
        operatorRoles: operator.roles,
        action: AuditAction.SYSTEM_SETTING_UPDATED,
        targetType: 'SYSTEM_SETTING',
        targetId: 'GLOBAL_SETTINGS',
        beforeSummary: changedBefore,
        afterSummary: changedAfter,
      });
    }

    return {
      updatedCount: changedCount,
      settings: await this.listAll(),
    };
  }
}
