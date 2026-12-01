import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AuditAction,
  BLOCKED_PUBLIC_AI_LEVELS,
  ConfidentialityLevel,
} from '../../common/enums';
import { AuthUser } from '../../common/decorators';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';

/**
 * AI 密级隔离大模型路由网关（独立单一职责 Service）
 * - 硬编码合规红线：CONFIDENTIAL / CUSTOMER_DRAWING / IATF_SPECIAL 绝对禁止外发公有云 API，
 *   强制路由至内网私有 Ollama 或离线本地规则引擎并写入安全拦截审计日志；
 * - 普通密级优先走已配置的国内大模型 API，未配密钥时无缝使用内网 Ollama 或本地规则引擎。
 */
@Injectable()
export class AiLlmRouterService {
  private readonly logger = new Logger(AiLlmRouterService.name);

  constructor(
    private readonly settingsService: SettingsService,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  async callAdvisoryModel(params: {
    confidentialityLevel: ConfidentialityLevel;
    systemPrompt: string;
    userPrompt: string;
    localFallback: () => Record<string, any>;
    operator: AuthUser;
    fileId: string;
    docNumber: string;
  }): Promise<{
    routingChannel: string;
    modelVersion: string;
    blockedPublicCloud: boolean;
    payload: Record<string, any>;
  }> {
    const isRestricted = BLOCKED_PUBLIC_AI_LEVELS.includes(
      params.confidentialityLevel,
    );
    const runtime = await this.settingsService.getAiRuntimeConfig();
    const ollamaUrl = runtime.ollamaUrl || this.config.get<string>('LOCAL_OLLAMA_URL') || '';
    const ollamaModel = runtime.ollamaModel || this.config.get<string>('LOCAL_OLLAMA_MODEL') || 'qwen2.5:7b';
    const cnApiUrl = runtime.cnApiUrl || this.config.get<string>('CN_LLM_API_BASE_URL') || '';
    const cnApiKey = runtime.cnApiKey || this.config.get<string>('CN_LLM_API_KEY') || '';
    const cnModel = runtime.cnModel || this.config.get<string>('CN_LLM_MODEL') || 'qwen-plus';

    // 合规红线拦截：保密/客户图纸/IATF特殊特性严禁发送公有云 API
    if (isRestricted) {
      await this.auditService.append({
        operatorId: params.operator.id,
        operatorName: params.operator.displayName,
        operatorRoles: params.operator.roles,
        action: AuditAction.AI_PUBLIC_CLOUD_BLOCKED,
        targetType: 'AI_RECORD',
        targetId: params.fileId,
        docNumber: params.docNumber,
        afterSummary: {
          confidentialityLevel: params.confidentialityLevel,
          policy: 'HARD_BLOCK_PUBLIC_CLOUD_API',
          routedTo: ollamaUrl ? 'LOCAL_OLLAMA' : 'LOCAL_RULE_ENGINE',
        },
      });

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
                { role: 'system', content: params.systemPrompt },
                { role: 'user', content: params.userPrompt },
              ],
            }),
            signal: AbortSignal.timeout(25000),
          });
          if (res.ok) {
            const data: any = await res.json();
            const parsed = JSON.parse(data?.message?.content || '{}');
            return {
              routingChannel: 'LOCAL_OLLAMA',
              modelVersion: `ollama/${ollamaModel}`,
              blockedPublicCloud: true,
              payload: { ...params.localFallback(), ...parsed },
            };
          }
        } catch (err: any) {
          this.logger.warn(`Local Ollama unavailable (${err?.message}); using local rule engine.`);
        }
      }

      return {
        routingChannel: 'LOCAL_RULE_ENGINE',
        modelVersion: 'local-rule-qms-engine-1.0 (密级隔离纯本地)',
        blockedPublicCloud: true,
        payload: params.localFallback(),
      };
    }

    // 普通密级：优先国内大模型 OpenAI 兼容 API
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
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: params.systemPrompt },
              { role: 'user', content: params.userPrompt },
            ],
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const content = data?.choices?.[0]?.message?.content;
          if (content) {
            const parsed = JSON.parse(content);
            return {
              routingChannel: 'CN_LLM_API',
              modelVersion: cnModel,
              blockedPublicCloud: false,
              payload: { ...params.localFallback(), ...parsed },
            };
          }
        }
      } catch (err: any) {
        this.logger.warn(`CN LLM API call failed (${err?.message}); checking local Ollama / rule engine.`);
      }
    }

    // 未配云端密钥时普通密级也走内网私有 Ollama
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
              { role: 'system', content: params.systemPrompt },
              { role: 'user', content: params.userPrompt },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const parsed = JSON.parse(data?.message?.content || '{}');
          return {
            routingChannel: 'LOCAL_OLLAMA',
            modelVersion: `ollama/${ollamaModel}`,
            blockedPublicCloud: false,
            payload: { ...params.localFallback(), ...parsed },
          };
        }
      } catch (err: any) {
        this.logger.warn(`Local Ollama call failed (${err?.message}); falling back to local rule engine.`);
      }
    }

    return {
      routingChannel: 'LOCAL_RULE_ENGINE',
      modelVersion: 'local-rule-qms-engine-1.0 (离线规则摘要引擎)',
      blockedPublicCloud: false,
      payload: params.localFallback(),
    };
  }

  /**
   * 测试当前后台配置的大模型连通性（仅管理员 ADMIN 可调用）
   */
  async testConnection(_operator: AuthUser) {
    const runtime = await this.settingsService.getAiRuntimeConfig();
    const results: {
      channel: string;
      ok: boolean;
      latencyMs?: number;
      detail: string;
    }[] = [];

    if (runtime.cnApiUrl && runtime.cnApiKey) {
      const t0 = Date.now();
      try {
        const res = await fetch(`${runtime.cnApiUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${runtime.cnApiKey}`,
          },
          body: JSON.stringify({
            model: runtime.cnModel,
            max_tokens: 16,
            temperature: 0,
            messages: [{ role: 'user', content: '请只回复 OK' }],
          }),
          signal: AbortSignal.timeout(10000),
        });
        const latencyMs = Date.now() - t0;
        if (res.ok) {
          const data: any = await res.json();
          const reply = data?.choices?.[0]?.message?.content?.trim() || 'OK';
          results.push({
            channel: `云端 API (${runtime.cnModel})`,
            ok: true,
            latencyMs,
            detail: `连通成功 (${latencyMs}ms)，模型响应：${reply}`,
          });
        } else {
          const errText = await res.text().catch(() => '');
          results.push({
            channel: `云端 API (${runtime.cnModel})`,
            ok: false,
            latencyMs,
            detail: `HTTP ${res.status}：${errText.slice(0, 180) || '请检查 API 地址、模型名称或 API Key 是否正确'}`,
          });
        }
      } catch (err: any) {
        results.push({
          channel: `云端 API (${runtime.cnModel})`,
          ok: false,
          latencyMs: Date.now() - t0,
          detail: `连接失败：${err?.message || '网络超时'}`,
        });
      }
    }

    if (runtime.ollamaUrl) {
      const t0 = Date.now();
      try {
        const res = await fetch(`${runtime.ollamaUrl.replace(/\/$/, '')}/api/tags`, {
          signal: AbortSignal.timeout(5000),
        });
        const latencyMs = Date.now() - t0;
        if (res.ok) {
          const data: any = await res.json();
          const models = (data?.models || []).map((m: any) => m.name).slice(0, 6);
          results.push({
            channel: `内网 Ollama (${runtime.ollamaModel})`,
            ok: true,
            latencyMs,
            detail: `内网服务在线 (${latencyMs}ms)，已加载模型：${models.join('、') || '暂无模型'}`,
          });
        } else {
          results.push({
            channel: `内网 Ollama (${runtime.ollamaModel})`,
            ok: false,
            latencyMs,
            detail: `HTTP ${res.status}，请检查内网 Ollama 服务状态`,
          });
        }
      } catch (err: any) {
        results.push({
          channel: `内网 Ollama (${runtime.ollamaModel})`,
          ok: false,
          latencyMs: Date.now() - t0,
          detail: `内网 Ollama 不可达：${err?.message || '连接拒绝'}`,
        });
      }
    }

    if (results.length === 0) {
      return {
        ok: true,
        activeMode: 'LOCAL_RULE_ENGINE',
        message: '未配置云端 API Key 或内网 Ollama 地址，当前自动运行在【免费离线本地规则引擎】模式。',
        results: [
          {
            channel: '本地规则与检索摘要引擎',
            ok: true,
            latencyMs: 1,
            detail: '内置免费引擎运行正常，零外发风险',
          },
        ],
      };
    }

    const anyOk = results.some((r) => r.ok);
    return {
      ok: anyOk,
      activeMode: results.find((r) => r.ok)?.channel || 'LOCAL_RULE_ENGINE',
      message: anyOk
        ? '大模型通道测试通过，已实时生效！'
        : '配置的大模型通道连接失败，业务会自动降级到本地免费引擎不受阻断。',
      results,
    };
  }
}
