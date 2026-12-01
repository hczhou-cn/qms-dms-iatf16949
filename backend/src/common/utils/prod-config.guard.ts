import { Logger } from '@nestjs/common';

const WEAK_JWT_DEFAULTS = new Set([
  '',
  'change-this-jwt-secret-in-production',
  'qms-dms-secret-change-in-prod',
  'secret',
  'jwt-secret',
]);

const WEAK_WEBHOOK_DEFAULTS = new Set([
  '',
  'qms-webhook-secret-2026',
  'change-me',
]);

/**
 * 生产环境启动强校验守卫（Fail-Fast）
 * 防止在 NODE_ENV=production 下误带演示后门、弱默认密钥或单机文件库上线
 */
export function assertProductionSafeConfig(logger = new Logger('ProdConfigGuard')) {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) return;

  const errors: string[] = [];

  const jwtSecret = (process.env.JWT_SECRET || '').trim();
  if (WEAK_JWT_DEFAULTS.has(jwtSecret) || jwtSecret.length < 32) {
    errors.push('JWT_SECRET 必须配置为至少 32 位高强度随机密钥，禁止使用默认值');
  }

  const appSecretKey = (process.env.APP_SECRET_KEY || '').trim();
  if (!appSecretKey || appSecretKey.length < 32) {
    errors.push('APP_SECRET_KEY 必须配置为至少 32 位高强度随机密钥（用于 AES-256-GCM 静态加密敏感密钥）');
  }

  const webhookSecret = (process.env.APPROVAL_WEBHOOK_SECRET || '').trim();
  if (WEAK_WEBHOOK_DEFAULTS.has(webhookSecret) || webhookSecret.length < 16) {
    errors.push('APPROVAL_WEBHOOK_SECRET 必须配置为至少 16 位高强度随机密钥，禁止使用默认值');
  }

  if (process.env.ALLOW_DEMO_LOGIN === 'true') {
    errors.push('生产环境严禁开启 ALLOW_DEMO_LOGIN=true（会暴露演示账号与免密模拟登录）');
  }

  if (process.env.ALLOW_UNSIGNED_WEBHOOK_DEMO === 'true') {
    errors.push('生产环境严禁开启 ALLOW_UNSIGNED_WEBHOOK_DEMO=true（审批回调必须校验 HMAC 签名）');
  }

  const dbType = (process.env.DB_TYPE || 'sqljs').toLowerCase();
  if (dbType !== 'postgres' && process.env.ALLOW_SQLJS_IN_PROD !== 'true') {
    errors.push('生产环境必须配置 DB_TYPE=postgres（禁止使用单机内存 sqljs 承载生产数据）');
  }

  if (errors.length > 0) {
    for (const msg of errors) {
      logger.error(`[PROD_SECURITY_BLOCK] ${msg}`);
    }
    throw new Error(
      `生产环境安全配置强校验未通过（共 ${errors.length} 项），已阻止启动：\n- ${errors.join('\n- ')}`,
    );
  }

  logger.log('Production security configuration guard passed (strict secrets, demo disabled, PostgreSQL verified).');
}

export function isDemoLoginEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }
  return process.env.ALLOW_DEMO_LOGIN !== 'false';
}
