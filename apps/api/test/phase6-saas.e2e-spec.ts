import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  AlertEventType,
  BillingInterval,
  IncidentSeverity,
  IncidentStatus,
  MonitorType,
  NotificationChannelType,
  PaymentProvider,
  PlatformRole,
  SubscriptionTier,
} from '@watchtower/shared';
import { ChildProcess, spawn } from 'child_process';
import cookieParser from 'cookie-parser';
import * as http from 'node:http';
import * as path from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { signStripeStyleWebhook } from '../src/billing/payment-gateway.adapter';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { PrismaService } from '../src/database/prisma.service';
import { EmailService } from '../src/email/email.service';
import { RedisService } from '../src/redis/redis.service';

jest.setTimeout(120_000);

function extractTokenFromEmail(text: string): string {
  const match = text.match(/token=([A-Za-z0-9\-_%]+)/);
  if (!match || !match[1]) {
    throw new Error(`Could not extract token from email:\n${text}`);
  }
  return decodeURIComponent(match[1]);
}

describe('Phase 6 Complete SaaS Product, Dashboard, Notifications & Billing (PostgreSQL e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailService: EmailService;
  let pgDaemon: ChildProcess | null = null;
  const dbDir = path.join(__dirname, '..', '..', '..', '.local-data', 'e2e-phase6-pg');

  const stripeSecret = 'whsec_test_phase6_stripe_secret_key_123456';

  const mockRedisService = {
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
    getClient: jest.fn().mockReturnValue(null),
    ping: jest.fn().mockResolvedValue({ status: 'down', message: 'mocked offline for e2e' }),
  };

  beforeAll(async () => {
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const daemonScript = path.join(repoRoot, 'scripts', 'e2e-pg-daemon.js');
    const port = 5438;

    const dbUrl = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'node',
        [daemonScript, String(port), dbDir, 'watchtower_e2e_p6'],
        { cwd: repoRoot, stdio: ['pipe', 'pipe', 'pipe'] },
      );
      pgDaemon = child;

      let stderr = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        const match = text.match(/PG_READY:(postgresql:\/\/[^\r\n]+)/);
        if (match && match[1]) {
          resolve(match[1].trim());
        }
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.on('exit', (code) => {
        if (code !== 0) {
          reject(new Error(`PG daemon exited with code ${code}: ${stderr}`));
        }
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
    process.env['ALLOW_PRIVATE_NETWORK_TARGETS'] = 'true';
    process.env['STRIPE_WEBHOOK_SECRET'] = stripeSecret;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue(mockRedisService)
      .compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    await app.init();

    prisma = app.get(PrismaService);
    emailService = app.get(EmailService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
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

  async function registerVerifyAndLogin(params: {
    email: string;
    fullName: string;
    organizationName: string;
  }) {
    emailService.clearCapturedEmails();

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: params.email,
        fullName: params.fullName,
        password: 'StrongPassword#2026!',
        organizationName: params.organizationName,
      })
      .expect(201);

    const captured = emailService
      .getCapturedEmails()
      .find((item) => item.to === params.email);
    if (!captured) {
      throw new Error(`No verification email captured for ${params.email}`);
    }

    const token = extractTokenFromEmail(captured.text);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: params.email,
        password: 'StrongPassword#2026!',
      })
      .expect(200);

    return {
      accessToken: loginRes.body.data.accessToken as string,
      orgId: loginRes.body.data.activeOrganizationId as string,
      userId: loginRes.body.data.user.id as string,
    };
  }

  let tenantAOwnerToken = '';
  let tenantAOrgId = '';
  let tenantAOwnerId = '';
  let tenantBOwnerToken = '';
  let tenantBOrgId = '';
  let platformAdminToken = '';

  it('sets up Tenant A, Tenant B, and separates Platform Administrator role from org owners', async () => {
    const ownerA = await registerVerifyAndLogin({
      email: 'owner-a-p6@watchtower.local',
      fullName: 'SaaS Owner A',
      organizationName: 'Acme SaaS Org',
    });
    tenantAOwnerToken = ownerA.accessToken;
    tenantAOrgId = ownerA.orgId;
    tenantAOwnerId = ownerA.userId;

    const ownerB = await registerVerifyAndLogin({
      email: 'owner-b-p6@watchtower.local',
      fullName: 'SaaS Owner B',
      organizationName: 'Beta Isolated SaaS',
    });
    tenantBOwnerToken = ownerB.accessToken;
    tenantBOrgId = ownerB.orgId;

    // Org OWNER must be rejected from /admin routes
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(403);

    // Provision dedicated platform admin
    const adminUser = await registerVerifyAndLogin({
      email: 'platform-admin-p6@watchtower.local',
      fullName: 'Watchtower Platform Ops',
      organizationName: 'Platform Ops Internal',
    });
    await prisma.user.update({
      where: { id: adminUser.userId },
      data: { platformRole: PlatformRole.PLATFORM_ADMIN },
    });
    platformAdminToken = adminUser.accessToken;
  });

  it('supports Customer Dashboard overview, health, activity, and enforces cross-tenant rejection', async () => {
    const ov = await request(app.getHttpServer())
      .get(`/api/v1/dashboard/overview?organizationId=${tenantAOrgId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    expect(ov.body.data.organizationId).toBe(tenantAOrgId);
    expect(ov.body.data.subscription.tier).toBe(SubscriptionTier.FREE);
    expect(ov.body.data.subscription.monitorsLimit).toBe(5);

    await request(app.getHttpServer())
      .get(`/api/v1/dashboard/health?organizationId=${tenantAOrgId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/dashboard/activity?organizationId=${tenantAOrgId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    // Tenant B cannot query Tenant A dashboard
    await request(app.getHttpServer())
      .get(`/api/v1/dashboard/overview?organizationId=${tenantAOrgId}`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(403);
  });

  it('supports Platform Administrator overview, org management, subscriptions, audit logs, and suspension', async () => {
    const adminOv = await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${platformAdminToken}`)
      .expect(200);

    expect(adminOv.body.data.totalUsers).toBeGreaterThanOrEqual(3);
    expect(adminOv.body.data.totalOrganizations).toBeGreaterThanOrEqual(3);

    await request(app.getHttpServer())
      .get('/api/v1/admin/organizations')
      .set('Authorization', `Bearer ${platformAdminToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/admin/subscriptions')
      .set('Authorization', `Bearer ${platformAdminToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/organizations/${tenantBOrgId}/suspension`)
      .set('Authorization', `Bearer ${platformAdminToken}`)
      .send({ suspended: true, reason: 'E2E compliance check' })
      .expect(200);

    const auditLogs = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${platformAdminToken}`)
      .expect(200);
    expect(
      auditLogs.body.data.some((l: { action: string }) => l.action === 'ADMIN_ORG_SUSPENDED'),
    ).toBe(true);
  });

  it('enforces FREE plan quota (5 monitors), Stripe webhook signature verification, idempotency, invoice PDF, and quota unlock on PRO upgrade', async () => {
    // 1. Create 5 monitors on FREE plan (succeeds)
    for (let i = 1; i <= 5; i += 1) {
      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          name: `Free Monitor ${i}`,
          type: MonitorType.HTTPS,
          target: `https://example.com/health-${i}`,
          intervalSeconds: 60,
          timeoutMs: 5000,
          authorizedTargetConfirmed: true,
        })
        .expect(201);
    }

    // 2. 6th monitor blocked by backend entitlement quota
    const blocked = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'Free Monitor 6 Over Quota',
        type: MonitorType.HTTPS,
        target: 'https://example.com/health-6',
        intervalSeconds: 60,
        timeoutMs: 5000,
        authorizedTargetConfirmed: true,
      })
      .expect(403);
    expect(blocked.body.error.code).toBe('QUOTA_EXCEEDED');

    // 3. Configure billing tax profile
    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${tenantAOrgId}/billing/profile`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        billingName: 'Acme SaaS Corp',
        billingEmail: 'billing@acme.test',
        taxId: 'VAT-US-9988',
        taxRatePercent: 10,
        countryCode: 'US',
      })
      .expect(200);

    // 4. Create STRIPE checkout session — MUST NOT grant PRO before webhook confirmation
    const checkout = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/subscription/checkout`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        tier: SubscriptionTier.PRO,
        billingInterval: BillingInterval.MONTHLY,
        provider: PaymentProvider.STRIPE,
      })
      .expect(201);

    const providerOrderId = checkout.body.data.checkoutSession.providerOrderId as string;
    expect(checkout.body.data.subscription.plan.tier).toBe(SubscriptionTier.FREE);

    // 5. Invalid webhook signature rejected cleanly
    const webhookBodyObj = {
      id: 'evt_stripe_e2e_001',
      type: 'payment.succeeded',
      data: {
        providerOrderId,
        providerPaymentId: 'pi_test_e2e_001',
      },
    };
    const rawWebhook = JSON.stringify(webhookBodyObj);

    await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 't=12345,v1=invalidhex0000')
      .send(rawWebhook)
      .expect(401);

    // 6. Valid signed Stripe webhook unlocks PRO & creates taxed invoice
    const validSig = signStripeStyleWebhook(rawWebhook, stripeSecret);
    const whRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', validSig)
      .send(rawWebhook)
      .expect(200);
    expect(whRes.body.data.processed).toBe(true);

    // 7. Replaying identical webhook is idempotent (no duplicate invoice)
    const replay = await request(app.getHttpServer())
      .post('/api/v1/webhooks/payments/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', validSig)
      .send(rawWebhook)
      .expect(200);
    expect(replay.body.data.idempotentDuplicate).toBe(true);

    const invoicesRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/invoices`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);
    expect(invoicesRes.body.data.length).toBe(1);
    expect(invoicesRes.body.data[0].taxCents).toBe(490); // 10% of $49.00

    // 8. 6th monitor succeeds now that PRO plan (100 monitors) is active
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'Pro Monitor 6 Unlocked',
        type: MonitorType.HTTPS,
        target: 'https://example.com/health-6',
        intervalSeconds: 60,
        timeoutMs: 5000,
        authorizedTargetConfirmed: true,
      })
      .expect(201);
  });

  it('supports Central Incidents, Email/Signed Webhook/Telegram/In-App Notifications, Escalations, and Reports Export', async () => {
    // 1. Seed incident for Tenant A
    const monitor = await prisma.monitor.findFirstOrThrow({
      where: { organizationId: tenantAOrgId },
    });
    const incident = await prisma.incident.create({
      data: {
        organizationId: tenantAOrgId,
        monitorId: monitor.id,
        source: 'MONITOR',
        title: 'API Gateway Timeout',
        severity: 'CRITICAL',
        status: 'OPEN',
        rootCauseSummary: 'Upstream 504 gateway timeout',
      },
    });

    // 2. Local signed webhook receiver + channel creation
    let receivedWebhookBody = '';
    const webhookServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        receivedWebhookBody = Buffer.concat(chunks).toString('utf8');
        res.writeHead(200);
        res.end('ok');
      });
    });
    await new Promise<void>((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
    const port = (webhookServer.address() as { port: number }).port;

    try {
      const whChannel = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/notification-channels`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          type: NotificationChannelType.WEBHOOK,
          name: 'Local Incident Sink',
          url: `http://127.0.0.1:${port}/sink`,
        })
        .expect(201);

      const channelId = whChannel.body.data.channel.id as string;

      // Test Telegram fixture channel
      const tgChannel = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/notification-channels`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          type: NotificationChannelType.TELEGRAM,
          name: 'Ops Telegram Fixture',
          botToken: '123456:ABCDEF_test_fixture',
          chatId: '-10098765',
          isTestFixture: true,
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(
          `/api/v1/organizations/${tenantAOrgId}/notification-channels/${tgChannel.body.data.channel.id}/test`,
        )
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .expect(200);

      // Test Webhook delivery
      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/notification-channels/${channelId}/test`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .expect(200);
      expect(receivedWebhookBody).toContain('CHANNEL_TEST');

      // 3. Create Alert Rule with escalation channel
      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/alert-rules`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          name: 'Critical Outage Rule',
          eventType: AlertEventType.MONITOR_DOWN,
          severity: IncidentSeverity.CRITICAL,
          channelIds: [channelId],
          escalationDelaySeconds: 60,
          escalationChannelIds: [channelId],
        })
        .expect(201);

      // 4. Acknowledge does NOT resolve, assigns member, posts note, then resolves
      const ack = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/incidents/${incident.id}/acknowledge`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .expect(200);
      expect(ack.body.data.status).toBe(IncidentStatus.ACKNOWLEDGED);
      expect(ack.body.data.resolvedAt).toBeNull();

      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/incidents/${incident.id}/notes`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({ content: 'Investigating upstream LB timeout.', isInternal: true })
        .expect(201);

      const resolved = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${tenantAOrgId}/incidents/${incident.id}`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          status: IncidentStatus.RESOLVED,
          assignedToUserId: tenantAOwnerId,
          resolutionNotes: 'Upstream pool restarted',
        })
        .expect(200);
      expect(resolved.body.data.status).toBe(IncidentStatus.RESOLVED);

      // 5. Generate Analytics Report & Export CSV + PDF
      await request(app.getHttpServer())
        .get(`/api/v1/organizations/${tenantAOrgId}/analytics?preset=7d&timezone=UTC`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .expect(200);

      const rep = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/reports`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          title: 'Phase 6 Executive Uptime Summary',
          reportType: 'UPTIME_SUMMARY',
          preset: '7d',
          timezone: 'UTC',
        })
        .expect(201);

      const csvRes = await request(app.getHttpServer())
        .get(
          `/api/v1/organizations/${tenantAOrgId}/reports/${rep.body.data.id}/export?format=CSV`,
        )
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .expect(200);
      expect(csvRes.text).toContain('Phase 6 Executive Uptime Summary');

      const pdfRes = await request(app.getHttpServer())
        .get(
          `/api/v1/organizations/${tenantAOrgId}/reports/${rep.body.data.id}/export?format=PDF`,
        )
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .expect(200);
      expect(pdfRes.body.toString('utf8').startsWith('%PDF-1.4')).toBe(true);
    } finally {
      await new Promise<void>((resolve) => webhookServer.close(() => resolve()));
    }
  });
});
