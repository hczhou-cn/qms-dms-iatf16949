import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

/**
 * 生产级全局统一异常过滤器
 * - 统一返回含 requestId 的标准错误结构，便于企业运维按 TraceId 秒级定位；
 * - 生产环境自动脱敏 500 底层 SQL / 堆栈信息，防止数据库结构与内部路径泄露；
 * - 输出结构化 JSON 错误日志，便于 ELK / Loki / Prometheus 采集告警。
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('GlobalExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { requestId?: string; user?: any }>();
    const isProd = process.env.NODE_ENV === 'production';
    const requestId = req.requestId || (req.headers['x-request-id'] as string) || 'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = '系统内部服务繁忙，请凭追踪号联系管理员';
    let errorName = 'InternalServerError';
    let extraPayload: Record<string, any> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const resp = exception.getResponse();
      if (typeof resp === 'string') {
        message = resp;
        errorName = exception.name;
      } else if (resp && typeof resp === 'object') {
        const obj = resp as Record<string, any>;
        message = obj.message || exception.message;
        errorName = obj.error || exception.name;
        const { statusCode: _sc, message: _m, error: _e, ...rest } = obj;
        if (Object.keys(rest).length > 0) extraPayload = rest;
      }
    } else if (exception instanceof Error) {
      errorName = exception.name;
      if (!isProd) {
        message = exception.message;
      }
    }

    // 5xx 写入结构化 JSON 错误日志供集中监控平台采集
    if (status >= 500) {
      this.logger.error(
        JSON.stringify({
          level: 'error',
          requestId,
          method: req.method,
          path: req.originalUrl || req.url,
          userId: req.user?.id || null,
          username: req.user?.username || null,
          statusCode: status,
          error: errorName,
          rawMessage: exception instanceof Error ? exception.message : String(exception),
          stack: exception instanceof Error ? exception.stack?.split('\n').slice(0, 6).join(' | ') : undefined,
        }),
      );
    }

    res.status(status).json({
      statusCode: status,
      error: errorName,
      message,
      requestId,
      path: req.originalUrl || req.url,
      timestamp: new Date().toISOString(),
      ...(extraPayload || {}),
    });
  }
}
