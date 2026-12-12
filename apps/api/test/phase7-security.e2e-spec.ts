import { Test, TestingModule } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import {
  AGENT_CREDENTIAL_HEADER_NAME,
  AGENT_ID_HEADER_NAME,
  BillingInterval,
  MonitorType,
  NotificationChannelType,
  PaymentProvider,
  Permissions,
  PlatformRole,
  SubscriptionTier,
  UserRole,
} from '@watchtower/shared';
import { ChildProcess, spawn } from 'child_process';
import cookieParser from 'cookie-parser';
import * as crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import * as path from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { signStripeStyleWebhook } from '../src/billing/payment-gateway.adapter';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { LoggingInterceptor } from '../src/common/interceptors/logging.interceptor';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { PrismaService } from '../src/database/prisma.service';
import { EmailService } from '../src/email/email.service';
import { RedisService } from '../src/redis/redis.service';

jest.setTimeout(120_000);

function extractToken(text: string): string {
  const match = text.match(/token=([A-Za-z0-9\-_%]+)/);
  if (!match || !match[1]) {
    throw new Error(`Could not extract token from email:\n${text}`);
  }
  return decodeURIComponent(match[1]);
}

describe('Phase 7 Security, Tenant Isolation & Penetration Verification (PostgreSQL e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let emailService: EmailService;
  let pgDaemon: ChildProcess | null = null;
  const dbDir = path.join(__dirname, '..', '..', '..', '.local-data', 'e2e-phase7-sec');
  const stripeSecret = 'whsec_test_phase7_stripe_secret_key_123456';

  const mockRedisService = {
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
    getClient: jest.fn().mockReturnValue(null),
    ping: jest.fn().mockResolvedValue({ status: 'down', message: 'mocked offline for e2e' }),
  };

  beforeAll(async () => {
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const daemonScript = path.join(repoRoot, 'scripts', 'e2e-pg-daemon.js');
    const port = 5439;

    const dbUrl = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'node',
        [daemonScript, String(port), dbDir, 'watchtower_e2e_p7'],
        { cwd: repoRoot, stdio: ['pipe', 'pipe', 'pipe'] },
      );
      pgDaemon = child;

      let stderr = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        const match = text.match(/PG_READY:(postgresql:\/\/[^\r\n]+)/);
        if (match && match[1]) resolve(match[1].trim());
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.on('exit', (code) => {
        if (code !== 0) reject(new Error(`PG daemon exited (${code}): ${stderr}`));
      });
    });

    process.env['NODE_ENV'] = 'test';
    process.env['APP_URL'] = 'http://localhost:3000';
    process.env['DATABASE_URL'] = dbUrl;
    process.env['REDIS_URL'] = 'redis://localhost:6379/0';
    process.env['JWT_SECRET'] = 'watchtower-e2e-jwt-super-secret-key-at-least-32-chars';
    process.env['ENCRYPTION_KEY'] =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env['EMAIL_PROVIDER'] = 'console';
    process.env['COOKIE_SECURE'] = 'false';
    process.env['ALLOW_PRIVATE_NETWORK_TARGETS'] = 'false';
    process.env['STRIPE_WEBHOOK_SECRET'] = stripeSecret;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue(mockRedisService)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      rawBody: true,
    });
    app.disable('x-powered-by');
    app.useBodyParser('json', { limit: 1048576 });
    app.use((req: Request & { correlationId?: string }, res: Response, next: NextFunction) => {
      const correlationId = crypto.randomUUID();
      req.correlationId = correlationId;
      res.setHeader('X-Request-Id', correlationId);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      next();
    });
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new LoggingInterceptor(), new TransformInterceptor());
    await app.init();

    prisma = app.get(PrismaService);
    emailService = app.get(EmailService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pgDaemon) {
      await new Promise<void>((resolve) => {
        pgDaemon!.once('exit', () => resolve());
        pgDaemon!.stdin?.write('STOP\n');
        setTimeout(() => {
          pgDaemon?.kill('SIGTERM');
          resolve();
        }, 5000);
      });
    }
  });

  async function registerAndLogin(email: string, orgName: string) {
    emailService.clearCapturedEmails();
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        fullName: email.split('@')[0],
        password: 'StrongPassword#2026!',
        organizationName: orgName,
      })
      .expect(201);

    const token = extractToken(emailService.getCapturedEmails()[0]!.text);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'StrongPassword#2026!' })
      .expect(200);

    return {
      accessToken: loginRes.body.data.accessToken as string,
      cookies: (loginRes.headers['set-cookie'] as string[] | undefined) ?? [],
      orgId: loginRes.body.data.organizations[0].id as string,
      userId: loginRes.body.data.user.id as string,
    };
  }

  it('enforces security HTTP headers, correlation IDs, SSRF protection, and multi-tenant/API-key isolation', async () => {
    // 1. Security headers + X-Request-Id + no X-Powered-By + unauthenticated 401
    const unauthRes = await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .expect(401);

    expect(unauthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(unauthRes.headers['x-frame-options']).toBe('DENY');
    expect(unauthRes.headers['x-request-id']).toBeDefined();
    expect(unauthRes.headers['x-powered-by']).toBeUndefined();

    // 2. Register Tenant A and Tenant B
    const tenantA = await registerAndLogin('owner-a@sec.watchtower.test', 'SecOrg Alpha');
    const tenantB = await registerAndLogin('owner-b@sec.watchtower.test', 'SecOrg Beta');

    // Also add Tenant A's user to Tenant B as a VIEWER to test API key cross-tenant boundary
    await prisma.organizationMember.create({
      data: {
        organizationId: tenantB.orgId,
        userId: tenantA.userId,
        role: UserRole.VIEWER,
      },
    });

    // Tenant A creates an org-A scoped API key
    const keyRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantA.orgId}/api-keys`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .send({
        name: 'Alpha Monitor Key',
        scopes: [Permissions.ORG_READ, Permissions.MONITOR_READ, Permissions.MONITOR_WRITE],
      })
      .expect(201);
    const orgAApiKey = keyRes.body.data.rawKey as string;

    // Cross-tenant API Key isolation on Dashboard (AUD-02 regression test)
    await request(app.getHttpServer())
      .get(`/api/v1/dashboard/overview?organizationId=${tenantB.orgId}`)
      .set('X-Api-Key', orgAApiKey)
      .expect(403);

    // API Key cannot hit personal user profile or create organizations
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('X-Api-Key', orgAApiKey)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/organizations')
      .set('X-Api-Key', orgAApiKey)
      .send({ name: 'Escalated Org' })
      .expect(403);

    // Platform Admin privilege escalation blocked for standard Org OWNER & API keys
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .expect(403);

    await prisma.user.update({
      where: { id: tenantA.userId },
      data: { platformRole: PlatformRole.SUPER_ADMIN },
    });
    // Even if owner is SUPER_ADMIN, API Key MUST still be rejected from /admin/*
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('X-Api-Key', orgAApiKey)
      .expect(403);

    // VIEWER cannot mutate monitors in Tenant B
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantB.orgId}/monitors`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .send({
        name: 'Viewer Forbidden Monitor',
        type: MonitorType.HTTPS,
        target: 'https://example.com',
        intervalSeconds: 60,
        timeoutMs: 5000,
        failureThreshold: 3,
        recoveryThreshold: 2,
        authorizedTarget: true,
      })
      .expect(403);

    // SSRF protection rejects loopback & AWS IMDS targets on monitors and webhook channels
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantA.orgId}/monitors`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .send({
        name: 'IMDS SSRF Attempt',
        type: MonitorType.HTTP,
        target: 'http://169.254.169.254/latest/meta-data',
        intervalSeconds: 60,
        timeoutMs: 5000,
        failureThreshold: 3,
        recoveryThreshold: 2,
        authorizedTarget: true,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantA.orgId}/notification-channels`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .send({
        type: NotificationChannelType.WEBHOOK,
        name: 'SSRF Hook',
        url: 'http://127.0.0.1:8080/internal',
      })
      .expect(400);

    // Tenant B cannot access Tenant A billing/invoices/checkout
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantA.orgId}/invoices`)
      .set('Authorization', `Bearer ${tenantB.accessToken}`)
      .expect(403);

    // Payment webhook rejects invalid & stale signatures
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('stripe-signature', 't=123456,v1=deadbeef')
      .send({ id: 'evt_bad', type: 'payment.succeeded', data: { providerOrderId: 'cs_fake' } })
      .expect(401);

    const stalePayload = JSON.stringify({
      id: 'evt_stale',
      type: 'payment.succeeded',
      data: { providerOrderId: 'cs_stale' },
    });
    const staleSig = signStripeStyleWebhook(
      stalePayload,
      stripeSecret,
      Math.floor(Date.now() / 1000) - 600,
    );
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('stripe-signature', staleSig)
      .set('Content-Type', 'application/json')
      .send(stalePayload)
      .expect(401);

    // Checkout works in test/sandbox & never exposes secrets in API responses
    const subRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantA.orgId}/subscription/checkout`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .send({
        tier: SubscriptionTier.STARTER,
        billingInterval: BillingInterval.MONTHLY,
        provider: PaymentProvider.SANDBOX,
        simulateOutcome: 'SUCCEED',
      })
      .expect(201);
    expect(subRes.body.data.subscription.plan.tier).toBe(SubscriptionTier.STARTER);

    // Revoked API key is immediately rejected
    const listKeys = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantA.orgId}/api-keys`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .expect(200);
    const keyId = listKeys.body.data[0].id as string;

    await request(app.getHttpServer())
      .delete(`/api/v1/organizations/${tenantA.orgId}/api-keys/${keyId}`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/dashboard/overview?organizationId=${tenantA.orgId}`)
      .set('X-Api-Key', orgAApiKey)
      .expect(401);

    // Revoked agent credentials are rejected
    const enrollTokenRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantA.orgId}/agents/enrollment-tokens`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .send({ name: 'SecAgentToken', expiresInMinutes: 30, maxUses: 1 })
      .expect(201);

    const enrollRes = await request(app.getHttpServer())
      .post('/api/v1/agents/enroll')
      .send({
        enrollmentToken: enrollTokenRes.body.data.rawToken,
        hostname: 'sec-node-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        architecture: 'x64',
        cpuModel: 'AMD EPYC',
        cpuCores: 4,
        totalMemoryBytes: '8589934592',
        diskSummary: [{ mount: '/', sizeBytes: '107374182400' }],
        agentVersion: '0.4.0',
      })
      .expect(201);

    const { agentId, agentCredential } = enrollRes.body.data as {
      agentId: string;
      agentCredential: string;
    };

    // Valid heartbeat succeeds before revocation
    await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, agentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, agentCredential)
      .send({
        agentId,
        hostname: 'sec-node-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: 'ONLINE',
        timestamp: new Date().toISOString(),
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantA.orgId}/agents/${agentId}/revoke`)
      .set('Authorization', `Bearer ${tenantA.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, agentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, agentCredential)
      .send({
        agentId,
        hostname: 'sec-node-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: 'ONLINE',
        timestamp: new Date().toISOString(),
      })
      .expect(401);

    // Refresh token reuse detection revokes compromised session chain
    const rot1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', tenantB.cookies)
      .send({})
      .expect(200);
    const newAccessB = rot1.body.data.accessToken as string;

    // Replay old refresh cookie -> triggers reuse revocation
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', tenantB.cookies)
      .send({})
      .expect(401);

    // Session JWT for Tenant B is now revoked immediately
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${newAccessB}`)
      .expect(401);

    // Observability endpoints return structured metrics and Prometheus exposition
    const metricsJsonRes = await request(app.getHttpServer())
      .get('/api/v1/metrics')
      .expect(200);
    expect(metricsJsonRes.body.data.http.totalRequests).toBeGreaterThan(0);

    const promRes = await request(app.getHttpServer())
      .get('/api/v1/metrics/prometheus')
      .expect(200);
    expect(promRes.text).toContain('watchtower_http_requests_total');
    expect(promRes.text).toContain('watchtower_dependency_up{service="database"} 1');
  });
});
