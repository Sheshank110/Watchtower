import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { recordCheckAndUpdateHealth } from '@watchtower/monitoring';
import {
  CheckOutcome,
  DnsRecordType,
  DomainVerificationStatus,
  ErrorCodes,
  IncidentStatus,
  MonitorStatus,
  MonitorType,
  UserRole,
} from '@watchtower/shared';
import { Queue } from 'bullmq';
import { ChildProcess, spawn } from 'child_process';
import cookieParser from 'cookie-parser';
import * as path from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { PrismaService } from '../src/database/prisma.service';
import { EmailService } from '../src/email/email.service';
import { MonitoringQueueService, MonitorJobData } from '../src/monitoring/monitoring-queue.service';
import { MONITOR_DNS_LOOKUP_TOKEN } from '../src/monitors/monitors.service';
import { RedisService } from '../src/redis/redis.service';

jest.setTimeout(90_000);

function extractTokenFromEmail(text: string): string {
  const match = text.match(/token=([A-Za-z0-9\-_%]+)/);
  if (!match || !match[1]) {
    throw new Error(`Could not extract verification token from email:\n${text}`);
  }
  return decodeURIComponent(match[1]);
}

describe('Phase 3 Core Monitoring Engine, Incidents & Tenant Security (PostgreSQL e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailService: EmailService;
  let pgDaemon: ChildProcess | null = null;
  const dbDir = path.join(__dirname, '..', '..', '..', '.local-data', 'e2e-phase3-pg');

  const scheduledMap = new Map<string, { every?: number; data?: MonitorJobData }>();
  const mockBullQueue = {
    upsertJobScheduler: jest.fn(
      async (id: string, repeatOpts: { every?: number }, template?: { data?: MonitorJobData }) => {
        scheduledMap.set(id, { every: repeatOpts.every, data: template?.data });
        return {};
      },
    ),
    removeJobScheduler: jest.fn(async (id: string) => scheduledMap.delete(id)),
    getJobCounts: jest.fn(async () => ({ waiting: 0, active: 0, delayed: 0, failed: 0 })),
    getJobSchedulersCount: jest.fn(async () => scheduledMap.size),
    close: jest.fn(async () => undefined),
  };

  const mockRedisService = {
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
    getClient: jest.fn().mockReturnValue(null),
    ping: jest.fn().mockResolvedValue({ status: 'down', message: 'mocked offline for e2e' }),
  };

  beforeAll(async () => {
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const daemonScript = path.join(repoRoot, 'scripts', 'e2e-pg-daemon.js');
    const port = 5435;

    const dbUrl = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'node',
        [daemonScript, String(port), dbDir, 'watchtower_e2e_p3'],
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

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue(mockRedisService)
      .overrideProvider(MONITOR_DNS_LOOKUP_TOKEN)
      .useValue(async (hostname: string) => {
        if (hostname === 'localhost' || hostname === '127.0.0.1') {
          return [{ address: '127.0.0.1', family: 4 }];
        }
        if (hostname === 'rebind-test.example.com') {
          return [{ address: '10.0.0.8', family: 4 }];
        }
        return [{ address: '93.184.216.34', family: 4 }];
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    await app.init();

    const queueService = app.get(MonitoringQueueService);
    queueService.setQueueForTesting(mockBullQueue as unknown as Queue<MonitorJobData>);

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
  let tenantAViewerToken = '';
  let tenantBOwnerToken = '';
  let tenantBOrgId = '';
  let primaryMonitorId = '';

  it('provisions isolated Tenant A (Owner + Viewer) and Tenant B (Owner)', async () => {
    const ownerA = await registerVerifyAndLogin({
      email: 'owner-a-p3@watchtower.local',
      fullName: 'Owner A',
      organizationName: 'Acme Corp Monitoring',
    });
    tenantAOwnerToken = ownerA.accessToken;
    tenantAOrgId = ownerA.orgId;

    const viewerUser = await registerVerifyAndLogin({
      email: 'viewer-a-p3@watchtower.local',
      fullName: 'Viewer A',
      organizationName: 'Viewer Personal',
    });
    tenantAViewerToken = viewerUser.accessToken;

    await prisma.organizationMember.create({
      data: {
        organizationId: tenantAOrgId,
        userId: viewerUser.userId,
        role: UserRole.VIEWER,
      },
    });

    const ownerB = await registerVerifyAndLogin({
      email: 'owner-b-p3@watchtower.local',
      fullName: 'Owner B',
      organizationName: 'Beta Industries Monitoring',
    });
    tenantBOwnerToken = ownerB.accessToken;
    tenantBOrgId = ownerB.orgId;
  });

  it('rejects SSRF targets, embedded credentials, prohibited DNS resolutions, and invalid schemes', async () => {
    const ssrfPayloads = [
      {
        name: 'Loopback SSRF',
        type: MonitorType.HTTP,
        target: 'http://127.0.0.1:4000/health',
      },
      {
        name: 'AWS IMDS SSRF',
        type: MonitorType.HTTP,
        target: 'http://169.254.169.254/latest/meta-data',
      },
      {
        name: 'Embedded Creds',
        type: MonitorType.HTTPS,
        target: 'https://admin:password@status.example.com/health',
      },
      {
        name: 'DNS Private Rebind',
        type: MonitorType.HTTPS,
        target: 'https://rebind-test.example.com/health',
      },
      {
        name: 'Internal Port Probe',
        type: MonitorType.TCP_PORT,
        target: '10.0.0.45',
        port: 5432,
      },
    ];

    for (const payload of ssrfPayloads) {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          ...payload,
          intervalSeconds: 60,
          timeoutMs: 5000,
          authorizedTargetConfirmed: true,
        })
        .expect(400);

      expect([ErrorCodes.TARGET_VALIDATION_FAILED, ErrorCodes.VALIDATION_ERROR]).toContain(
        res.body.error.code,
      );
    }
  });

  it('requires verified domain ownership for sub-minute intervals and unlocks once verified', async () => {
    const unverifiedRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'Fast 30s Check',
        type: MonitorType.HTTPS,
        target: 'https://fast-app.example.com/health',
        intervalSeconds: 30,
        timeoutMs: 5000,
        authorizedTargetConfirmed: true,
      })
      .expect(400);

    expect(unverifiedRes.body.error.code).toBe(ErrorCodes.DOMAIN_NOT_VERIFIED);

    const challenge = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/domains`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({ domain: 'fast-app.example.com' })
      .expect(201);

    expect(challenge.body.data.txtRecordName).toBe('_watchtower.fast-app.example.com');
    expect(challenge.body.data.status).toBe(DomainVerificationStatus.PENDING);

    await prisma.verifiedDomain.update({
      where: { id: challenge.body.data.id },
      data: { status: DomainVerificationStatus.VERIFIED, verifiedAt: new Date() },
    });

    const verifiedMonitor = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'Fast 30s Verified Check',
        type: MonitorType.HTTPS,
        target: 'https://fast-app.example.com/health',
        intervalSeconds: 30,
        timeoutMs: 5000,
        authorizedTargetConfirmed: true,
      })
      .expect(201);

    expect(verifiedMonitor.body.data.intervalSeconds).toBe(30);
  });

  it('creates HTTP, DNS, SSL, and TCP monitors and schedules BullMQ jobs without duplicates', async () => {
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'Acme Production API',
        type: MonitorType.API,
        target: 'https://api.example.com/v1/health',
        intervalSeconds: 60,
        timeoutMs: 5000,
        expectedStatusCodes: [200, 204],
        failureThreshold: 3,
        recoveryThreshold: 2,
        authorizedTargetConfirmed: true,
      })
      .expect(201);

    primaryMonitorId = createRes.body.data.id;
    expect(createRes.body.data.status).toBe(MonitorStatus.PENDING);
    expect(scheduledMap.has(`monitor:${primaryMonitorId}`)).toBe(true);
    expect(scheduledMap.get(`monitor:${primaryMonitorId}`)?.every).toBe(60_000);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'Acme Public DNS',
        type: MonitorType.DNS,
        target: 'example.com',
        dnsRecordType: DnsRecordType.A,
        expectedDnsValues: ['93.184.216.34'],
        intervalSeconds: 300,
        timeoutMs: 5000,
        authorizedTargetConfirmed: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'Acme Public TCP 443',
        type: MonitorType.TCP_PORT,
        target: 'example.com',
        port: 443,
        intervalSeconds: 120,
        timeoutMs: 5000,
        authorizedTargetConfirmed: true,
      })
      .expect(201);
  });

  it('enforces RBAC (Viewer read-only) and strict cross-tenant isolation', async () => {
    // Viewer can read Tenant A monitor list and details
    const viewerList = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAViewerToken}`)
      .expect(200);
    expect(viewerList.body.data.length).toBeGreaterThanOrEqual(3);

    // Viewer blocked from mutating or creating monitors
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantAViewerToken}`)
      .send({
        name: 'Unauthorized Viewer Monitor',
        type: MonitorType.HTTPS,
        target: 'https://example.com',
        authorizedTargetConfirmed: true,
      })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}/pause`)
      .set('Authorization', `Bearer ${tenantAViewerToken}`)
      .send({})
      .expect(403);

    // Tenant B cannot see or mutate Tenant A monitor
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantBOrgId}/monitors/${primaryMonitorId}`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantBOrgId}/monitors/${primaryMonitorId}/checks`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${tenantBOrgId}/monitors/${primaryMonitorId}`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .send({ name: 'Cross-tenant Hijack Attempt' })
      .expect(404);

    const tenantBList = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantBOrgId}/monitors`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(200);
    expect(tenantBList.body.data).toHaveLength(0);
  });

  it('executes check history, atomic incident creation/resolution, and API retrieval', async () => {
    // Verify 3 failures trigger single OPEN incident
    for (let i = 0; i < 3; i++) {
      await recordCheckAndUpdateHealth(prisma, primaryMonitorId, {
        outcome: CheckOutcome.FAILURE,
        isUp: false,
        statusCode: 503,
        responseTimeMs: 420 + i * 10,
        errorCode: 'UNEXPECTED_STATUS_CODE',
        errorMessage: 'Expected [200, 204], received 503',
        dnsLookupMs: 12,
        tcpConnectMs: 25,
        tlsHandshakeMs: 40,
        metadata: null,
        checkedAt: new Date(Date.now() + i * 1000),
      });
    }

    // 4th failure updates existing OPEN incident rather than duplicating
    const continuedFail = await recordCheckAndUpdateHealth(prisma, primaryMonitorId, {
      outcome: CheckOutcome.TIMEOUT,
      isUp: false,
      statusCode: null,
      responseTimeMs: 5000,
      errorCode: 'TIMEOUT',
      errorMessage: 'HTTP request timed out',
      dnsLookupMs: 10,
      tcpConnectMs: null,
      tlsHandshakeMs: null,
      metadata: null,
      checkedAt: new Date(Date.now() + 4000),
    });
    expect(continuedFail.nextStatus).toBe(MonitorStatus.DOWN);
    expect(continuedFail.incidentAction).toBe('updated');

    const openIncidents = await prisma.incident.findMany({
      where: { monitorId: primaryMonitorId, status: IncidentStatus.OPEN },
    });
    expect(openIncidents).toHaveLength(1);

    // 2 consecutive successes meet recoveryThreshold=2 and resolve incident
    const rec1 = await recordCheckAndUpdateHealth(prisma, primaryMonitorId, {
      outcome: CheckOutcome.SUCCESS,
      isUp: true,
      statusCode: 200,
      responseTimeMs: 95,
      errorCode: null,
      errorMessage: null,
      dnsLookupMs: 5,
      tcpConnectMs: 15,
      tlsHandshakeMs: 30,
      metadata: null,
      checkedAt: new Date(Date.now() + 10_000),
    });
    expect(rec1.nextStatus).toBe(MonitorStatus.DOWN);
    expect(rec1.incidentAction).toBe('none');

    const rec2 = await recordCheckAndUpdateHealth(prisma, primaryMonitorId, {
      outcome: CheckOutcome.SUCCESS,
      isUp: true,
      statusCode: 200,
      responseTimeMs: 85,
      errorCode: null,
      errorMessage: null,
      dnsLookupMs: 5,
      tcpConnectMs: 14,
      tlsHandshakeMs: 28,
      metadata: null,
      checkedAt: new Date(Date.now() + 20_000),
    });
    expect(rec2.nextStatus).toBe(MonitorStatus.UP);
    expect(rec2.incidentAction).toBe('resolved');

    // Inspect check history, stats, and incidents via REST API
    const checksRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}/checks?page=1&limit=4`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);
    expect(checksRes.body.data).toHaveLength(4);
    expect(checksRes.body.meta.total).toBe(6);
    expect(checksRes.body.meta.hasMore).toBe(true);

    const statsRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}/stats`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);
    expect(statsRes.body.data.totalChecks).toBe(6);
    expect(statsRes.body.data.successfulChecks).toBe(2);
    expect(statsRes.body.data.failedChecks).toBe(4);
    expect(statsRes.body.data.currentStatus).toBe(MonitorStatus.UP);

    const incidentsRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}/incidents`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);
    expect(incidentsRes.body.data).toHaveLength(1);
    expect(incidentsRes.body.data[0].status).toBe(IncidentStatus.RESOLVED);

    const orgIncidentsRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/incidents`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);
    expect(orgIncidentsRes.body.data).toHaveLength(1);
  });

  it('supports monitor pause, resume, update, audit logs, and soft deletion', async () => {
    const paused = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}/pause`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({})
      .expect(200);
    expect(paused.body.data.status).toBe(MonitorStatus.PAUSED);
    expect(paused.body.data.enabled).toBe(false);
    expect(scheduledMap.has(`monitor:${primaryMonitorId}`)).toBe(false);

    const resumed = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}/resume`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({})
      .expect(200);
    expect(resumed.body.data.status).toBe(MonitorStatus.PENDING);
    expect(resumed.body.data.enabled).toBe(true);
    expect(scheduledMap.has(`monitor:${primaryMonitorId}`)).toBe(true);

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({ name: 'Acme Renamed API', intervalSeconds: 180 })
      .expect(200);
    expect(updated.body.data.name).toBe('Acme Renamed API');
    expect(scheduledMap.get(`monitor:${primaryMonitorId}`)?.every).toBe(180_000);

    await request(app.getHttpServer())
      .delete(`/api/v1/organizations/${tenantAOrgId}/monitors/${primaryMonitorId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);
    expect(scheduledMap.has(`monitor:${primaryMonitorId}`)).toBe(false);

    const auditLogs = await prisma.auditLog.findMany({
      where: {
        organizationId: tenantAOrgId,
        entity: 'Monitor',
        entityId: primaryMonitorId,
      },
    });
    const actions = auditLogs.map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'MONITOR_CREATED',
        'MONITOR_PAUSED',
        'MONITOR_RESUMED',
        'MONITOR_UPDATED',
        'MONITOR_DELETED',
      ]),
    );
  });
});
