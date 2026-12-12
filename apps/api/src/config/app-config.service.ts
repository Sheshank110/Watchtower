import { Injectable } from '@nestjs/common';
import { EnvConfig, validateEnv } from '@watchtower/validators';

@Injectable()
export class AppConfigService {
  private readonly config: EnvConfig;

  constructor() {
    this.config = validateEnv(process.env);
  }

  get nodeEnv(): string {
    return this.config.NODE_ENV;
  }

  get isProduction(): boolean {
    return this.config.NODE_ENV === 'production';
  }

  get appUrl(): string {
    return this.config.APP_URL;
  }

  get port(): number {
    return this.config.PORT;
  }

  get apiHost(): string {
    return this.config.API_HOST;
  }

  get corsOrigins(): string[] {
    return this.config.CORS_ORIGINS.split(',').map((origin) => origin.trim());
  }

  get databaseUrl(): string {
    return this.config.DATABASE_URL;
  }

  get redisUrl(): string {
    return this.config.REDIS_URL;
  }

  get jwtSecret(): string {
    return this.config.JWT_SECRET;
  }

  get jwtExpiresIn(): string {
    return this.config.JWT_EXPIRES_IN;
  }

  get accessTokenTtlSeconds(): number {
    return this.config.ACCESS_TOKEN_TTL_SECONDS;
  }

  get refreshTokenTtlDays(): number {
    return this.config.REFRESH_TOKEN_TTL_DAYS;
  }

  get cookieSecure(): boolean {
    return this.config.COOKIE_SECURE || this.isProduction;
  }

  get encryptionKey(): string {
    return this.config.ENCRYPTION_KEY;
  }

  get rateLimitTtl(): number {
    return this.config.RATE_LIMIT_TTL;
  }

  get rateLimitMax(): number {
    return this.config.RATE_LIMIT_MAX;
  }

  get authRateLimitMax(): number {
    return this.config.AUTH_RATE_LIMIT_MAX;
  }

  get emailProvider(): 'smtp' | 'console' {
    return this.config.EMAIL_PROVIDER;
  }

  get smtpHost(): string {
    return this.config.SMTP_HOST;
  }

  get smtpPort(): number {
    return this.config.SMTP_PORT;
  }

  get smtpSecure(): boolean {
    return this.config.SMTP_SECURE;
  }

  get smtpUser(): string {
    return this.config.SMTP_USER;
  }

  get smtpPass(): string {
    return this.config.SMTP_PASS;
  }

  get smtpFrom(): string {
    return this.config.SMTP_FROM;
  }

  get minMonitorIntervalSeconds(): number {
    return this.config.MIN_MONITOR_INTERVAL_SECONDS;
  }

  get maxMonitorIntervalSeconds(): number {
    return this.config.MAX_MONITOR_INTERVAL_SECONDS;
  }

  get defaultMonitorTimeoutMs(): number {
    return this.config.DEFAULT_MONITOR_TIMEOUT_MS;
  }

  get maxHttpResponseBytes(): number {
    return this.config.MAX_HTTP_RESPONSE_BYTES;
  }

  get allowPrivateNetworkTargets(): boolean {
    return this.config.ALLOW_PRIVATE_NETWORK_TARGETS;
  }

  get agentOfflineCheckIntervalMs(): number {
    return this.config.AGENT_OFFLINE_CHECK_INTERVAL_MS;
  }

  get agentMaxPayloadBytes(): number {
    return this.config.AGENT_MAX_PAYLOAD_BYTES;
  }

  get paymentProvider(): 'sandbox' | 'stripe' | 'razorpay' {
    return this.config.PAYMENT_PROVIDER;
  }

  get allowSandboxPayments(): boolean {
    return this.config.ALLOW_SANDBOX_PAYMENTS;
  }

  get enableSwagger(): boolean {
    return this.config.ENABLE_SWAGGER;
  }

  get metricsAuthToken(): string {
    return this.config.METRICS_AUTH_TOKEN;
  }

  get maxRequestBodyBytes(): number {
    return this.config.MAX_REQUEST_BODY_BYTES;
  }

  get dataRetentionCheckDays(): number {
    return this.config.DATA_RETENTION_CHECK_DAYS;
  }

  get dataRetentionAuditDays(): number {
    return this.config.DATA_RETENTION_AUDIT_DAYS;
  }

  get stripeWebhookSecret(): string {
    return this.config.STRIPE_WEBHOOK_SECRET;
  }

  get razorpayWebhookSecret(): string {
    return this.config.RAZORPAY_WEBHOOK_SECRET;
  }

  get telegramApiBaseUrl(): string {
    return this.config.TELEGRAM_API_BASE_URL;
  }
}
