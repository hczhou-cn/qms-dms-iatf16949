import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { RedisService } from '../../modules/redis/redis.service';

/**
 * 生产级安全响应头 + 全链路 TraceId + Redis 分布式分级限流中间件
 */
@Injectable()
export class SecurityAndRateLimitMiddleware implements NestMiddleware {
  constructor(private readonly redisService: RedisService) {}

  async use(req: Request, res: Response, next: NextFunction) {
    // 1. 请求全链路追踪 ID
    const reqId = (req.headers['x-request-id'] as string) || uuidv4();
    (req as any).requestId = reqId;
    res.setHeader('X-Request-Id', reqId);

    // 2. 生产级 HTTP 安全响应头（等价 Helmet 核心策略）
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // 3. Redis 分布式分级限流（登录接口防爆破 25次/分钟；常规 API 600次/分钟）
    if (process.env.DISABLE_RATE_LIMIT === 'true') {
      return next();
    }

    // 优先使用 Nginx 覆写后的 X-Real-IP（防止客户端伪造 X-Forwarded-For 绕过登录防爆破限流）
    const trustProxy = process.env.TRUST_PROXY === 'true' || process.env.NODE_ENV === 'production';
    const ip =
      (trustProxy ? (req.headers['x-real-ip'] as string)?.trim() : '') ||
      req.socket?.remoteAddress ||
      req.ip ||
      'unknown';
    const isAuthLogin = req.path.includes('/auth/login');
    const limit = isAuthLogin
      ? parseInt(process.env.RATE_LIMIT_LOGIN || '25', 10)
      : parseInt(process.env.RATE_LIMIT_API || '600', 10);
    const windowSec = 60;
    const bucketKey = `rl:${isAuthLogin ? 'login' : 'api'}:${ip}`;

    const count = await this.redisService.incrementWindow(bucketKey, windowSec);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - count)));

    if (count > limit) {
      res.status(429).json({
        statusCode: 429,
        message: isAuthLogin
          ? '登录请求过于频繁，请 1 分钟后重试'
          : '请求频率超过生产限流阈值，请稍后再试',
        requestId: reqId,
      });
      return;
    }

    next();
  }
}
