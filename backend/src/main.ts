import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { assertProductionSafeConfig } from './common/utils/prod-config.guard';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  // 生产环境启动安全强校验（严禁携带演示后门/弱默认密钥上线）
  assertProductionSafeConfig(logger);

  // 开启 rawBody 以支持外部 OA / 企微 Webhook 原始字节流 HMAC-SHA256 严格验签
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const isProd = process.env.NODE_ENV === 'production';

  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  app.useGlobalFilters(new GlobalExceptionFilter());

  // 生产环境支持通过 CORS_ORIGINS 严格限制来源白名单
  const corsOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : null;

  app.enableCors({
    origin: corsOrigins && corsOrigins.length > 0 ? corsOrigins : true,
    credentials: true,
    exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
    }),
  );

  // 生产环境默认关闭公开 Swagger 文档（可通过 ENABLE_SWAGGER=true 按需开启）
  const enableSwagger =
    process.env.ENABLE_SWAGGER !== undefined
      ? process.env.ENABLE_SWAGGER === 'true'
      : !isProd;

  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('QMS-DMS 质量体系文件文控系统 API')
      .setDescription(
        'ISO 9001 / IATF 16949 受控文件全生命周期管理、外部审批回调桥接、培训闭环、密级隔离AI建议、不可篡改审计追踪与外审证据包接口',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = parseInt(process.env.PORT || '3000', 10);
  await app.listen(port);
  logger.log(`QMS-DMS Backend running at http://localhost:${port}/api (env=${process.env.NODE_ENV || 'development'})`);
  if (enableSwagger) {
    logger.log(`Swagger API Docs available at http://localhost:${port}/api/docs`);
  }
}

bootstrap();
