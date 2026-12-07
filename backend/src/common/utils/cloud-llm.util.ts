export type CloudLlmProtocol = 'GEMINI_NATIVE' | 'ANTHROPIC' | 'OPENAI_COMPAT';

export interface CloudLlmCallParams {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt?: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}

export interface CloudLlmCallResult {
  ok: boolean;
  text: string;
  status?: number;
  protocol: CloudLlmProtocol;
  protocolLabel: string;
  latencyMs: number;
  errorDetail?: string;
}

const PROTOCOL_LABELS: Record<CloudLlmProtocol, string> = {
  GEMINI_NATIVE: 'Google Gemini 原生协议',
  ANTHROPIC: 'Anthropic Claude 协议',
  OPENAI_COMPAT: 'OpenAI 兼容协议',
};

export function detectCloudLlmProtocol(apiBaseUrl: string): CloudLlmProtocol {
  const lower = String(apiBaseUrl || '').trim().toLowerCase();
  if (
    (lower.includes('generativelanguage.googleapis.com') && !lower.includes('/openai')) ||
    lower.includes(':generatecontent')
  ) {
    return 'GEMINI_NATIVE';
  }
  if (lower.includes('api.anthropic.com') || /\/messages\/?$/.test(lower)) {
    return 'ANTHROPIC';
  }
  return 'OPENAI_COMPAT';
}

function stripQueryParams(url: string): string {
  const qIdx = url.indexOf('?');
  return qIdx >= 0 ? url.slice(0, qIdx) : url;
}

function buildGeminiNativeEndpoint(apiBaseUrl: string, model: string): string {
  const cleanUrl = stripQueryParams(apiBaseUrl.trim()).replace(/\/+$/, '');
  const cleanModel = (model || 'gemini-2.5-flash').trim().replace(/^models\//, '');
  if (cleanUrl.toLowerCase().includes(':generatecontent')) {
    return cleanUrl;
  }
  if (/\/models\/[^/]+$/i.test(cleanUrl)) {
    return `${cleanUrl}:generateContent`;
  }
  if (/\/models$/i.test(cleanUrl)) {
    return `${cleanUrl}/${encodeURIComponent(cleanModel)}:generateContent`;
  }
  if (/\/v1(beta|alpha)?$/i.test(cleanUrl)) {
    return `${cleanUrl}/models/${encodeURIComponent(cleanModel)}:generateContent`;
  }
  return `${cleanUrl}/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;
}

function buildAnthropicEndpoint(apiBaseUrl: string): string {
  const cleanUrl = stripQueryParams(apiBaseUrl.trim()).replace(/\/+$/, '');
  if (/\/messages$/i.test(cleanUrl)) return cleanUrl;
  if (/\/v1$/i.test(cleanUrl)) return `${cleanUrl}/messages`;
  return `${cleanUrl}/v1/messages`;
}

function buildOpenAiCompatEndpoint(apiBaseUrl: string): string {
  const cleanUrl = stripQueryParams(apiBaseUrl.trim()).replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(cleanUrl)) return cleanUrl;
  return `${cleanUrl}/chat/completions`;
}

function formatErrorHint(url: string, err: any): string {
  const msg = String(err?.cause?.message || err?.message || '网络请求失败');
  const lowerUrl = url.toLowerCase();
  const isOverseas =
    lowerUrl.includes('googleapis.com') ||
    lowerUrl.includes('openai.com') ||
    lowerUrl.includes('anthropic.com');
  if (isOverseas && /timeout|aborted|fetch failed|econnrefused|enotfound|etimedout/i.test(msg)) {
    return `${msg}（提示：海外官方接口直连超时/被拦截，请确认运行后端的机器可访问外网/开启系统代理，或改用中转 API 地址）`;
  }
  return msg;
}

/**
 * 统一解析云端大模型返回的 JSON 对象（自动剥离 Markdown ```json ... ``` 代码块围栏）
 */
export function extractJsonObject(raw: string): Record<string, any> | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  const fenced = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(fenced);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // 尝试提取最外层 { ... }
    const start = fenced.indexOf('{');
    const end = fenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(fenced.slice(start, end + 1));
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * 统一云端大模型调用适配层：
 * 自动识别 Google Gemini 原生协议、Anthropic Claude 协议、以及所有 OpenAI 兼容协议
 * （含 Gemini OpenAI 兼容端点、OpenAI、DeepSeek、通义千问、智谱、Kimi、OpenRouter 等）
 */
export async function callCloudLlmChat(params: CloudLlmCallParams): Promise<CloudLlmCallResult> {
  const protocol = detectCloudLlmProtocol(params.apiBaseUrl);
  const protocolLabel = PROTOCOL_LABELS[protocol];
  const timeoutMs = params.timeoutMs ?? 20000;
  const t0 = Date.now();

  try {
    if (protocol === 'GEMINI_NATIVE') {
      const endpoint = buildGeminiNativeEndpoint(params.apiBaseUrl, params.model);
      const generationConfig: Record<string, any> = {
        temperature: params.temperature ?? 0.2,
      };
      if (params.maxTokens) generationConfig.maxOutputTokens = params.maxTokens;
      if (params.jsonMode) generationConfig.responseMimeType = 'application/json';

      const body: Record<string, any> = {
        contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
        generationConfig,
      };
      if (params.systemPrompt) {
        body.systemInstruction = { parts: [{ text: params.systemPrompt }] };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Date.now() - t0;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          text: '',
          status: res.status,
          protocol,
          protocolLabel,
          latencyMs,
          errorDetail: `HTTP ${res.status}：${errText.slice(0, 260) || '请检查 Gemini API Key 或模型名称（如 gemini-2.5-flash）'}`,
        };
      }
      const data: any = await res.json();
      const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
      const nonThought = parts.filter((p) => !p?.thought && typeof p?.text === 'string');
      const text = (nonThought.length ? nonThought : parts)
        .map((p) => p?.text || '')
        .join('')
        .trim();
      return {
        ok: Boolean(text),
        text,
        status: res.status,
        protocol,
        protocolLabel,
        latencyMs,
        ...(text ? {} : { errorDetail: '模型返回空内容（请调大 maxTokens 或检查模型名）' }),
      };
    }

    if (protocol === 'ANTHROPIC') {
      const endpoint = buildAnthropicEndpoint(params.apiBaseUrl);
      const body: Record<string, any> = {
        model: params.model,
        max_tokens: params.maxTokens ?? 1024,
        temperature: params.temperature ?? 0.2,
        messages: [{ role: 'user', content: params.userPrompt }],
      };
      if (params.systemPrompt) body.system = params.systemPrompt;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': params.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Date.now() - t0;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          text: '',
          status: res.status,
          protocol,
          protocolLabel,
          latencyMs,
          errorDetail: `HTTP ${res.status}：${errText.slice(0, 260) || '请检查 Claude API Key 或模型名称'}`,
        };
      }
      const data: any = await res.json();
      const text = (data?.content || [])
        .filter((b: any) => b?.type === 'text' && typeof b?.text === 'string')
        .map((b: any) => b.text)
        .join('')
        .trim();
      return {
        ok: Boolean(text),
        text,
        status: res.status,
        protocol,
        protocolLabel,
        latencyMs,
        ...(text ? {} : { errorDetail: '模型返回空内容' }),
      };
    }

    // OPENAI_COMPAT（覆盖 OpenAI / Gemini OpenAI 兼容 / DeepSeek / 通义千问 / 智谱 / Kimi / OpenRouter / 中转站）
    const endpoint = buildOpenAiCompatEndpoint(params.apiBaseUrl);
    const messages: { role: string; content: string }[] = [];
    if (params.systemPrompt) messages.push({ role: 'system', content: params.systemPrompt });
    messages.push({ role: 'user', content: params.userPrompt });

    const body: Record<string, any> = {
      model: params.model,
      temperature: params.temperature ?? 0.2,
      messages,
    };
    if (params.maxTokens) body.max_tokens = params.maxTokens;
    if (params.jsonMode) body.response_format = { type: 'json_object' };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        text: '',
        status: res.status,
        protocol,
        protocolLabel,
        latencyMs,
        errorDetail: `HTTP ${res.status}：${errText.slice(0, 260) || '请检查 API 地址、模型名称或 API Key 是否正确'}`,
      };
    }
    const data: any = await res.json();
    const rawContent = data?.choices?.[0]?.message?.content;
    const text = Array.isArray(rawContent)
      ? rawContent.map((p: any) => p?.text || '').join('').trim()
      : String(rawContent || '').trim();
    return {
      ok: Boolean(text),
      text,
      status: res.status,
      protocol,
      protocolLabel,
      latencyMs,
      ...(text ? {} : { errorDetail: '模型返回空内容' }),
    };
  } catch (err: any) {
    return {
      ok: false,
      text: '',
      protocol,
      protocolLabel,
      latencyMs: Date.now() - t0,
      errorDetail: formatErrorHint(params.apiBaseUrl, err),
    };
  }
}
