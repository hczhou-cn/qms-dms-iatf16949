import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../settings/settings.service';
import { RedisService } from '../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../../common/enums';
import { AuthUser } from '../../common/decorators';

export interface NotificationDispatchRecord {
  id: string;
  eventType: string;
  title: string;
  channelsAttempted: string[];
  deliveredChannels: string[];
  errors: string[];
  mode: 'LIVE' | 'DRY_RUN_NO_CHANNEL';
  dispatchedAt: string;
}

const RECENT_KEY = 'notifications:recent_log';

/**
 * 生产级多通道消息推送引擎（企业微信群机器人 Webhook + 企业微信自建应用消息 API）
 * - 支持热更新系统参数（AES-256-GCM 解密）与环境变量配置；
 * - 企微应用 access_token 自动存入 Redis 集群共享缓存（TTL 7000s），避免频繁刷接口；
 * - 所有推送结果记录审计追踪与近期回执队列，绝不阻塞核心文控事务。
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly settingsService: SettingsService,
    private readonly redisService: RedisService,
    private readonly auditService: AuditService,
  ) {}

  private async getWecomAppAccessToken(corpId: string, corpSecret: string): Promise<string | null> {
    const cacheKey = `wecom:token:${corpId}`;
    const cached = await this.redisService.get(cacheKey);
    if (cached) return cached;

    const res = await fetch(
      `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(corpId)}&corpsecret=${encodeURIComponent(corpSecret)}`,
      { signal: AbortSignal.timeout(8000) },
    );
    const data: any = await res.json();
    if (data?.access_token) {
      await this.redisService.set(cacheKey, data.access_token, 7000);
      return data.access_token;
    }
    throw new Error(`WeCom gettoken failed: ${data?.errmsg || res.status}`);
  }

  async dispatchAlert(params: {
    eventType: string;
    title: string;
    markdown: string;
    targetWecomUserIds?: string[];
    operator?: AuthUser;
    writeAudit?: boolean;
  }): Promise<NotificationDispatchRecord> {
    const webhookUrl = (
      (await this.settingsService.getRawValue('wecom_robot_webhook_url')) ||
      this.config.get<string>('WECOM_WEBHOOK_URL') ||
      ''
    ).trim();

    const corpId = (
      (await this.settingsService.getRawValue('wecom_corp_id')) ||
      this.config.get<string>('WECOM_CORP_ID') ||
      ''
    ).trim();
    const agentId = (
      (await this.settingsService.getRawValue('wecom_agent_id')) ||
      this.config.get<string>('WECOM_AGENT_ID') ||
      ''
    ).trim();
    const corpSecret = (this.config.get<string>('WECOM_CORP_SECRET') || '').trim();

    const channelsAttempted: string[] = [];
    const deliveredChannels: string[] = [];
    const errors: string[] = [];

    // 1. 企业微信群机器人 Webhook (Markdown 卡片)
    if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
      channelsAttempted.push('WECOM_ROBOT_WEBHOOK');
      try {
        const resp = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            msgtype: 'markdown',
            markdown: {
              content: `### ${params.title}\n${params.markdown}`,
            },
          }),
          signal: AbortSignal.timeout(8000),
        });
        const body: any = await resp.json().catch(() => ({}));
        if (resp.ok && (body.errcode === undefined || body.errcode === 0)) {
          deliveredChannels.push('WECOM_ROBOT_WEBHOOK');
        } else {
          errors.push(`WECOM_ROBOT_WEBHOOK: ${body.errmsg || `HTTP ${resp.status}`}`);
        }
      } catch (err: any) {
        errors.push(`WECOM_ROBOT_WEBHOOK: ${err?.message || 'network error'}`);
      }
    }

    // 2. 企业微信自建应用点对点消息 API
    const validTargets = (params.targetWecomUserIds || []).filter((id) => Boolean(id && id.trim()));
    if (corpId && corpSecret && agentId && validTargets.length > 0) {
      channelsAttempted.push('WECOM_APP_MESSAGE');
      try {
        const token = await this.getWecomAppAccessToken(corpId, corpSecret);
        if (token) {
          const resp = await fetch(
            `https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${encodeURIComponent(token)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                touser: validTargets.slice(0, 500).join('|'),
                msgtype: 'markdown',
                agentid: parseInt(agentId, 10),
                markdown: {
                  content: `### ${params.title}\n${params.markdown}`,
                },
              }),
              signal: AbortSignal.timeout(8000),
            },
          );
          const body: any = await resp.json().catch(() => ({}));
          if (resp.ok && body.errcode === 0) {
            deliveredChannels.push('WECOM_APP_MESSAGE');
          } else {
            errors.push(`WECOM_APP_MESSAGE: ${body.errmsg || `HTTP ${resp.status}`}`);
          }
        }
      } catch (err: any) {
        errors.push(`WECOM_APP_MESSAGE: ${err?.message || 'network error'}`);
      }
    }

    const record: NotificationDispatchRecord = {
      id: `NTF-${Date.now()}`,
      eventType: params.eventType,
      title: params.title,
      channelsAttempted,
      deliveredChannels,
      errors,
      mode: channelsAttempted.length > 0 ? 'LIVE' : 'DRY_RUN_NO_CHANNEL',
      dispatchedAt: new Date().toISOString(),
    };

    const existing = (await this.redisService.getJson<NotificationDispatchRecord[]>(RECENT_KEY)) || [];
    existing.unshift(record);
    await this.redisService.setJson(RECENT_KEY, existing.slice(0, 50), 86400 * 7);

    if (errors.length > 0) {
      this.logger.warn(`Notification dispatch partial/failed (${params.eventType}): ${errors.join('; ')}`);
    }

    if (params.writeAudit !== false) {
      await this.auditService.append({
        operatorId: params.operator?.id || 'SYSTEM_NOTIFY',
        operatorName: params.operator?.displayName || 'QMS消息通知引擎',
        operatorRoles: params.operator?.roles || ['SYSTEM'],
        action: AuditAction.NOTIFICATION_DISPATCHED,
        targetType: 'NOTIFICATION',
        targetId: record.id,
        afterSummary: {
          eventType: params.eventType,
          title: params.title,
          mode: record.mode,
          deliveredChannels,
          errorCount: errors.length,
        },
      });
    }

    return record;
  }

  async getRecentDispatches(): Promise<NotificationDispatchRecord[]> {
    return (await this.redisService.getJson<NotificationDispatchRecord[]>(RECENT_KEY)) || [];
  }

  async sendTestAlert(operator: AuthUser) {
    return this.dispatchAlert({
      eventType: 'ADMIN_CONNECTIVITY_TEST',
      title: 'QMS-DMS 生产消息通道连通性测试',
      markdown:
        `> 操作人：${operator.displayName}\n` +
        `> 触发时间：${new Date().toLocaleString('zh-CN', { hour12: false })}\n` +
        `> 状态：企业微信/合规巡检主动消息推送引擎运行正常。`,
      targetWecomUserIds: operator.wecomUserId ? [operator.wecomUserId] : [],
      operator,
      writeAudit: true,
    });
  }
}
