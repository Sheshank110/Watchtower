import { ForbiddenException } from '@nestjs/common';
import { PaymentProvider, SubscriptionTier, BillingInterval } from '@watchtower/shared';
import { validateEnv } from '@watchtower/validators';
import { BillingService } from '../billing/billing.service';
import { AppConfigService } from '../config/app-config.service';
import { sanitizeUrlForLogs } from './interceptors/logging.interceptor';
import { requestMetricsRegistry } from './observability/request-metrics.registry';

describe('Phase 7 Security Controls Unit Suite', () => {
  const baseProdEnv = {
    NODE_ENV: 'production',
    APP_URL: 'https://app.watchtower.example.com',
    DATABASE_URL: 'postgresql://watchtower:strongpassword@postgres:5432/watchtower',
    REDIS_URL: 'redis://:strongredis@redis:6379/0',
    JWT_SECRET: 'prod_very_strong_random_jwt_secret_at_least_64_characters_long_xx',
    ENCRYPTION_KEY: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
    COOKIE_SECURE: 'true',
    PAYMENT_PROVIDER: 'stripe',
    STRIPE_WEBHOOK_SECRET: 'whsec_live_real_secret_key_for_prod_test',
  };

  it('rejects development default secrets and insecure cookies/URLs when NODE_ENV=production', () => {
    expect(() =>
      validateEnv({
        ...baseProdEnv,
        JWT_SECRET: 'watchtower-dev-jwt-super-secret-key-at-least-32-chars-long',
      }),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      validateEnv({
        ...baseProdEnv,
        ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      }),
    ).toThrow(/ENCRYPTION_KEY/);

    expect(() =>
      validateEnv({
        ...baseProdEnv,
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/);

    expect(() =>
      validateEnv({
        ...baseProdEnv,
        APP_URL: 'http://app.watchtower.example.com',
      }),
    ).toThrow(/APP_URL/);

    expect(() =>
      validateEnv({
        ...baseProdEnv,
        PAYMENT_PROVIDER: 'sandbox',
      }),
    ).toThrow(/Sandbox payment provider/);

    expect(() => validateEnv(baseProdEnv)).not.toThrow();
  });

  it('redacts sensitive query parameters from HTTP request logs', () => {
    const clean = sanitizeUrlForLogs(
      '/api/v1/auth/verify-email?token=abc123secret&redirect=dashboard&apiKey=wt_live_999',
    );
    expect(clean).toContain('token=%5BREDACTED%5D');
    expect(clean).toContain('apiKey=%5BREDACTED%5D');
    expect(clean).toContain('redirect=dashboard');
    expect(clean).not.toContain('abc123secret');
    expect(clean).not.toContain('wt_live_999');
  });

  it('blocks sandbox payment simulation and sandbox webhook calls in production mode', async () => {
    const prodConfig = {
      isProduction: true,
      allowSandboxPayments: false,
      stripeWebhookSecret: 'whsec_live_test',
      razorpayWebhookSecret: 'rzp_live_test',
    } as unknown as AppConfigService;

    const billing = new BillingService(
      {} as never,
      prodConfig,
      {} as never,
      {} as never,
    );

    await expect(
      billing.createCheckoutSession({
        organizationId: '00000000-0000-4000-8000-000000000001',
        userId: '00000000-0000-4000-8000-000000000002',
        dto: {
          tier: SubscriptionTier.PRO,
          billingInterval: BillingInterval.MONTHLY,
          provider: PaymentProvider.SANDBOX,
          simulateOutcome: 'SUCCEED',
        },
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      billing.handlePaymentWebhook({
        provider: 'sandbox',
        rawBody: '{}',
        parsedBody: {},
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('tracks API request and error metrics accurately in memory', () => {
    const before = requestMetricsRegistry.getSnapshot();
    requestMetricsRegistry.record(200, 12);
    requestMetricsRegistry.record(503, 40);
    const after = requestMetricsRegistry.getSnapshot();

    expect(after.totalRequests).toBe(before.totalRequests + 2);
    expect(after.totalErrors5xx).toBe(before.totalErrors5xx + 1);
  });
});
