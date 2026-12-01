import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { v4 as uuidv4 } from 'uuid';

interface LocalEntry {
  value: string;
  expiresAt: number | null;
}

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

/**
 * 生产级分布式 Redis 基础设施服务
 * - 配置 REDIS_HOST 时直连 Redis 集群，支撑多副本共享限流、登录防爆破锁、定时任务分布式互斥锁与巡检报告缓存；
 * - 未配置 REDIS_HOST（本地单机开发模式）时无缝退化为进程内 TTL Map，零外部依赖即可运行。
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private connected = false;
  private readonly localStore = new Map<string, LocalEntry>();

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    const host = (this.config.get<string>('REDIS_HOST') || '').trim();
    if (!host) {
      this.logger.log('REDIS_HOST not set; running in single-node in-memory fallback mode.');
      return;
    }

    const port = parseInt(this.config.get<string>('REDIS_PORT') || '6379', 10);
    const password = (this.config.get<string>('REDIS_PASSWORD') || '').trim() || undefined;
    const db = parseInt(this.config.get<string>('REDIS_DB') || '0', 10);

    try {
      this.client = new Redis({
        host,
        port,
        password,
        db,
        keyPrefix: 'qmsdms:',
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times) => Math.min(times * 500, 5000),
      });

      this.client.on('ready', () => {
        this.connected = true;
      });
      this.client.on('close', () => {
        this.connected = false;
      });
      this.client.on('error', (err) => {
        this.connected = false;
        this.logger.warn(`Redis connection warning: ${err.message}`);
      });

      await this.client.connect();
      await this.client.ping();
      this.connected = true;
      this.logger.log(`Redis connected at ${host}:${port} (db=${db})`);
    } catch (err: any) {
      this.connected = false;
      if (process.env.NODE_ENV === 'production' && process.env.REQUIRE_REDIS === 'true') {
        throw new Error(`生产环境 Redis 强依赖连接失败 (${host}:${port}): ${err?.message}`);
      }
      this.logger.warn(
        `Redis unavailable (${err?.message}); falling back to in-memory store until Redis recovers.`,
      );
    }
  }

  async onModuleDestroy() {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
    }
  }

  private getLocal(key: string): string | null {
    const entry = this.localStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.localStore.delete(key);
      return null;
    }
    return entry.value;
  }

  private setLocal(key: string, value: string, ttlSeconds?: number) {
    this.localStore.set(key, {
      value,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
    });
  }

  async get(key: string): Promise<string | null> {
    if (this.client && this.connected) {
      try {
        return await this.client.get(key);
      } catch {
        // fallback below
      }
    }
    return this.getLocal(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (this.client && this.connected) {
      try {
        if (ttlSeconds && ttlSeconds > 0) {
          await this.client.set(key, value, 'EX', ttlSeconds);
        } else {
          await this.client.set(key, value);
        }
        return;
      } catch {
        // fallback below
      }
    }
    this.setLocal(key, value, ttlSeconds);
  }

  async del(key: string): Promise<void> {
    if (this.client && this.connected) {
      try {
        await this.client.del(key);
        return;
      } catch {
        // fallback below
      }
    }
    this.localStore.delete(key);
  }

  async getJson<T = any>(key: string): Promise<T | null> {
    const raw = await this.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson(key: string, data: any, ttlSeconds?: number): Promise<void> {
    await this.set(key, JSON.stringify(data), ttlSeconds);
  }

  /**
   * 分布式固定/滑动窗口计数限流（用于集群级 API / 登录防爆破限流）
   */
  async incrementWindow(key: string, windowSeconds: number): Promise<number> {
    if (this.client && this.connected) {
      try {
        const count = await this.client.incr(key);
        if (count === 1) {
          await this.client.expire(key, windowSeconds);
        }
        return count;
      } catch {
        // fallback to local
      }
    }
    const existing = this.getLocal(key);
    const next = existing ? parseInt(existing, 10) + 1 : 1;
    if (!existing) {
      this.setLocal(key, String(next), windowSeconds);
    } else {
      const entry = this.localStore.get(key);
      if (entry) entry.value = String(next);
    }
    return next;
  }

  /**
   * 分布式互斥锁（用于多副本下每日 08:30 合规巡检 Cron 防重入执行）
   */
  async acquireLock(lockKey: string, ttlMs: number): Promise<string | null> {
    const token = uuidv4();
    if (this.client && this.connected) {
      try {
        const ok = await this.client.set(lockKey, token, 'PX', ttlMs, 'NX');
        return ok === 'OK' ? token : null;
      } catch {
        // fallback below
      }
    }
    const existing = this.getLocal(lockKey);
    if (existing) return null;
    this.setLocal(lockKey, token, Math.ceil(ttlMs / 1000));
    return token;
  }

  async releaseLock(lockKey: string, token: string): Promise<void> {
    if (this.client && this.connected) {
      try {
        // ioredis keyPrefix applies automatically to KEYS when passed via eval only if prefixed manually
        const fullKey = `qmsdms:${lockKey}`;
        await this.client.eval(RELEASE_LOCK_LUA, 1, fullKey, token);
        return;
      } catch {
        // fallback below
      }
    }
    const existing = this.getLocal(lockKey);
    if (existing === token) {
      this.localStore.delete(lockKey);
    }
  }

  async getHealthInfo() {
    const configured = Boolean((this.config.get<string>('REDIS_HOST') || '').trim());
    if (!configured) {
      return { mode: 'MEMORY_FALLBACK', ok: true };
    }
    if (this.client && this.connected) {
      const t0 = Date.now();
      try {
        await this.client.ping();
        return { mode: 'REDIS', ok: true, latencyMs: Date.now() - t0 };
      } catch (err: any) {
        return { mode: 'REDIS', ok: false, error: err?.message };
      }
    }
    return { mode: 'REDIS_DEGRADED_FALLBACK', ok: false };
  }
}
