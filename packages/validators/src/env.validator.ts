import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_URL: z.string().url('APP_URL must be a valid URL').default('http://localhost:3000'),
  PORT: z.coerce.number().default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
  REDIS_URL: z.string().default('redis://localhost:6379/0'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ENCRYPTION_KEY: z
    .string()
    .length(64, 'ENCRYPTION_KEY must be a 64-character hex string (32 bytes)'),
  RATE_LIMIT_TTL: z.coerce.number().default(60),
  RATE_LIMIT_MAX: z.coerce.number().default(120),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().default(15),
  EMAIL_PROVIDER: z.enum(['smtp', 'console']).default('smtp'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('Watchtower Security <no-reply@watchtower.local>'),
  MIN_MONITOR_INTERVAL_SECONDS: z.coerce.number().int().min(10).default(30),
  MAX_MONITOR_INTERVAL_SECONDS: z.coerce.number().int().min(60).default(86400),
  DEFAULT_MONITOR_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(10000),
  MAX_HTTP_RESPONSE_BYTES: z.coerce.number().int().min(1024).default(1048576),
  ALLOW_PRIVATE_NETWORK_TARGETS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(10),
  WORKER_HEALTH_HOST: z.string().default('127.0.0.1'),
  WORKER_HEALTH_PORT: z.coerce.number().int().positive().default(4010),
  AGENT_OFFLINE_CHECK_INTERVAL_MS: z.coerce.number().int().min(5000).default(30000),
  AGENT_MAX_PAYLOAD_BYTES: z.coerce.number().int().min(4096).default(524288),
  PAYMENT_PROVIDER: z.enum(['sandbox', 'stripe', 'razorpay']).default('sandbox'),
  ALLOW_SANDBOX_PAYMENTS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ENABLE_SWAGGER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  METRICS_AUTH_TOKEN: z.string().optional().default(''),
  MAX_REQUEST_BODY_BYTES: z.coerce.number().int().min(4096).max(10485760).default(1048576),
  DATA_RETENTION_CHECK_DAYS: z.coerce.number().int().min(7).max(3650).default(90),
  DATA_RETENTION_AUDIT_DAYS: z.coerce.number().int().min(30).max(3650).default(365),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default('wt_test_stripe_whsec_local_dev_only'),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default('wt_test_razorpay_whsec_local_dev_only'),
  TELEGRAM_API_BASE_URL: z.string().url().default('https://api.telegram.org'),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') {
    return;
  }

  if (env.JWT_SECRET === 'watchtower-dev-jwt-super-secret-key-at-least-32-chars-long') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['JWT_SECRET'],
      message: 'Production NODE_ENV cannot use the default development JWT_SECRET',
    });
  }

  if (env.ENCRYPTION_KEY === '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['ENCRYPTION_KEY'],
      message: 'Production NODE_ENV cannot use the default development ENCRYPTION_KEY',
    });
  }

  if (!env.APP_URL.startsWith('https://')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['APP_URL'],
      message: 'Production APP_URL must use https://',
    });
  }

  if (!env.COOKIE_SECURE) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['COOKIE_SECURE'],
      message: 'Production COOKIE_SECURE must be true',
    });
  }

  if (env.PAYMENT_PROVIDER === 'sandbox' && !env.ALLOW_SANDBOX_PAYMENTS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['PAYMENT_PROVIDER'],
      message: 'Sandbox payment provider is disabled in production unless ALLOW_SANDBOX_PAYMENTS=true',
    });
  }

  if (
    env.PAYMENT_PROVIDER === 'stripe' &&
    env.STRIPE_WEBHOOK_SECRET === 'wt_test_stripe_whsec_local_dev_only'
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['STRIPE_WEBHOOK_SECRET'],
      message: 'Production Stripe integration requires a real STRIPE_WEBHOOK_SECRET',
    });
  }

  if (
    env.PAYMENT_PROVIDER === 'razorpay' &&
    env.RAZORPAY_WEBHOOK_SECRET === 'wt_test_razorpay_whsec_local_dev_only'
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['RAZORPAY_WEBHOOK_SECRET'],
      message: 'Production Razorpay integration requires a real RAZORPAY_WEBHOOK_SECRET',
    });
  }
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const errorDetails = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Environment validation failed:\n${errorDetails}`);
  }
  return parsed.data;
}
