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
import { callCloudLlmChat, extractJsonObject } from '../../common/utils/cloud-llm.util';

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

    // 普通密级：统一云端大模型调用（自动识别 Google Gemini 原生 / Anthropic Claude / OpenAI 兼容协议）
    if (cnApiUrl && cnApiKey) {
      const llmRes = await callCloudLlmChat({
        apiBaseUrl: cnApiUrl,
        apiKey: cnApiKey,
        model: cnModel,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        temperature: 0.2,
        jsonMode: true,
        timeoutMs: 20000,
      });
      if (llmRes.ok) {
        const parsed = extractJsonObject(llmRes.text);
        if (parsed) {
          return {
            routingChannel: 'CN_LLM_API',
            modelVersion: cnModel,
            blockedPublicCloud: false,
            payload: { ...params.localFallback(), ...parsed },
          };
        }
      } else {
        this.logger.warn(
          `Cloud LLM API (${llmRes.protocol}) failed: ${llmRes.errorDetail}; checking local Ollama / rule engine.`,
        );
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
   * 测试当前大模型连通性（支持直接传入未保存的表单草稿参数进行即时验证，兼容 Google Gemini / OpenAI / Claude / 国产大模型 / Ollama）
   */
  async testConnection(
    _operator: AuthUser,
    draftOverride?: {
      apiBaseUrl?: string;
      apiKey?: string;
      model?: string;
      ollamaUrl?: string;
      ollamaModel?: string;
    },
  ) {
    const saved = await this.settingsService.getAiRuntimeConfig();
    const overrideKey = String(draftOverride?.apiKey ?? '').trim();
    const effectiveApiKey =
      overrideKey === '__CLEAR__'
        ? ''
        : overrideKey && !overrideKey.includes('****')
          ? overrideKey
          : saved.cnApiKey;

    const runtime = {
      cnApiUrl:
        draftOverride?.apiBaseUrl !== undefined
          ? String(draftOverride.apiBaseUrl).trim()
          : saved.cnApiUrl,
      cnApiKey: effectiveApiKey,
      cnModel:
        draftOverride?.model !== undefined && String(draftOverride.model).trim()
          ? String(draftOverride.model).trim()
          : saved.cnModel || 'gemini-2.5-flash',
      ollamaUrl:
        draftOverride?.ollamaUrl !== undefined
          ? String(draftOverride.ollamaUrl).trim()
          : saved.ollamaUrl,
      ollamaModel:
        draftOverride?.ollamaModel !== undefined && String(draftOverride.ollamaModel).trim()
          ? String(draftOverride.ollamaModel).trim()
          : saved.ollamaModel,
    };

    const results: {
      channel: string;
      ok: boolean;
      latencyMs?: number;
      detail: string;
    }[] = [];

    if (runtime.cnApiUrl && runtime.cnApiKey) {
      const llmRes = await callCloudLlmChat({
        apiBaseUrl: runtime.cnApiUrl,
        apiKey: runtime.cnApiKey,
        model: runtime.cnModel,
        userPrompt: '请只回复 OK',
        temperature: 0,
        maxTokens: 256,
        timeoutMs: 15000,
      });
      if (llmRes.ok) {
        results.push({
          channel: `云端 API · ${llmRes.protocolLabel} (${runtime.cnModel})`,
          ok: true,
          latencyMs: llmRes.latencyMs,
          detail: `连通成功 (${llmRes.latencyMs}ms)，模型响应：${llmRes.text.slice(0, 60)}`,
        });
      } else {
        results.push({
          channel: `云端 API · ${llmRes.protocolLabel} (${runtime.cnModel})`,
          ok: false,
          latencyMs: llmRes.latencyMs,
          detail: llmRes.errorDetail || '连接失败，请检查 API 地址、模型名称或 API Key',
        });
      }
    } else if (runtime.cnApiUrl && !runtime.cnApiKey) {
      results.push({
        channel: '云端 API',
        ok: false,
        latencyMs: 0,
        detail: '已填写 API 地址但未填写 API Key，请粘贴密钥后再测试',
      });
    } else if (!runtime.cnApiUrl && runtime.cnApiKey) {
      results.push({
        channel: '云端 API',
        ok: false,
        latencyMs: 0,
        detail: '已填写 API Key 但未填写 API 地址（可点上方预设一键填充 Google Gemini / OpenAI / DeepSeek 等地址）',
      });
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
