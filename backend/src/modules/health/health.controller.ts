import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { Public } from '../../common/decorators';
import { StorageService } from '../storage/storage.service';
import { RedisService } from '../redis/redis.service';

@ApiTags('生产运维健康探针 (K8s / Nginx / Prometheus)')
@Controller('health')
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storageService: StorageService,
    private readonly redisService: RedisService,
  ) {}

  @Public()
  @Get()
  async liveness() {
    let dbOk = false;
    let dbLatencyMs = 0;
    const t0 = Date.now();
    try {
      await this.dataSource.query('SELECT 1');
      dbOk = true;
      dbLatencyMs = Date.now() - t0;
    } catch {
      dbOk = false;
    }

    const redisHealth = await this.redisService.getHealthInfo();
    const mem = process.memoryUsage();
    return {
      status: dbOk && redisHealth.ok ? 'ok' : 'degraded',
      service: 'qms-dms-backend',
      version: '1.0.0',
      env: process.env.NODE_ENV || 'development',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      dependencies: {
        database: {
          ok: dbOk,
          type: (process.env.DB_TYPE || 'sqljs').toLowerCase(),
          latencyMs: dbLatencyMs,
        },
        redis: redisHealth,
        storage: this.storageService.getStorageBackendInfo(),
      },
      memoryMB: {
        rss: Math.round(mem.rss / 1048576),
        heapUsed: Math.round(mem.heapUsed / 1048576),
        heapTotal: Math.round(mem.heapTotal / 1048576),
      },
    };
  }

  @Public()
  @Get('ready')
  async readiness() {
    try {
      await this.dataSource.query('SELECT 1');
      const redisHealth = await this.redisService.getHealthInfo();
      if (!redisHealth.ok && process.env.REQUIRE_REDIS === 'true') {
        throw new ServiceUnavailableException('Redis cluster not ready');
      }
      return {
        ready: true,
        redis: redisHealth.mode,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      if (err instanceof ServiceUnavailableException) throw err;
      throw new ServiceUnavailableException(`Database not ready: ${err?.message}`);
    }
  }
}
