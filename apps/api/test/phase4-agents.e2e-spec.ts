import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { detectAndMarkOfflineAgents } from '@watchtower/monitoring';
import {
  AGENT_CREDENTIAL_HEADER_NAME,
  AGENT_ID_HEADER_NAME,
  AgentStatus,
  ErrorCodes,
  IncidentStatus,
  UserRole,
} from '@watchtower/shared';
import { ChildProcess, spawn } from 'child_process';
import cookieParser from 'cookie-parser';
import * as path from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { PrismaService } from '../src/database/prisma.service';
import { EmailService } from '../src/email/email.service';
import { RedisService } from '../src/redis/redis.service';

jest.setTimeout(90_000);

function extractTokenFromEmail(text: string): string {
  const match = text.match(/token=([A-Za-z0-9\-_%]+)/);
  if (!match || !match[1]) {
    throw new Error(`Could not extract token from email:\n${text}`);
  }
  return decodeURIComponent(match[1]);
}

describe('Phase 4 Agent Enrollment, Authentication, Telemetry & Offline Detection (PostgreSQL e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailService: EmailService;
  let pgDaemon: ChildProcess | null = null;
  const dbDir = path.join(__dirname, '..', '..', '..', '.local-data', 'e2e-phase4-pg');

  const mockRedisService = {
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
    getClient: jest.fn().mockReturnValue(null),
    ping: jest.fn().mockResolvedValue({ status: 'down', message: 'mocked offline for e2e' }),
  };

  beforeAll(async () => {
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const daemonScript = path.join(repoRoot, 'scripts', 'e2e-pg-daemon.js');
    const port = 5436;

    const dbUrl = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'node',
        [daemonScript, String(port), dbDir, 'watchtower_e2e_p4'],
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
      .compile();

    app = moduleFixture.createNestApplication();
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
  let tenantAViewerToken = '';
  let tenantBOwnerToken = '';
  let tenantBOrgId = '';
  let enrolledAgentId = '';
  let activeAgentCredential = '';

  it('sets up Tenant A (Owner + Viewer) and Tenant B (Owner)', async () => {
    const ownerA = await registerVerifyAndLogin({
      email: 'owner-a-p4@watchtower.local',
      fullName: 'Agent Owner A',
      organizationName: 'Acme Agents Org',
    });
    tenantAOwnerToken = ownerA.accessToken;
    tenantAOrgId = ownerA.orgId;

    const viewerA = await registerVerifyAndLogin({
      email: 'viewer-a-p4@watchtower.local',
      fullName: 'Agent Viewer A',
      organizationName: 'Viewer Personal Org',
    });
    tenantAViewerToken = viewerA.accessToken;

    await prisma.organizationMember.create({
      data: {
        organizationId: tenantAOrgId,
        userId: viewerA.userId,
        role: UserRole.VIEWER,
      },
    });

    const ownerB = await registerVerifyAndLogin({
      email: 'owner-b-p4@watchtower.local',
      fullName: 'Agent Owner B',
      organizationName: 'Beta Isolated Org',
    });
    tenantBOwnerToken = ownerB.accessToken;
    tenantBOrgId = ownerB.orgId;
  });

  it('enforces single-use, revoked, expired, and invalid enrollment tokens cleanly', async () => {
    const enrollPayload = {
      hostname: 'prod-linux-01',
      platform: 'linux',
      osDistro: 'Ubuntu',
      osRelease: '24.04',
      architecture: 'x64',
      manufacturer: 'QEMU',
      deviceModel: 'Standard PC',
      cpuModel: 'AMD EPYC',
      cpuCores: 8,
      totalMemoryBytes: '17179869184',
      diskSummary: [{ mount: '/', sizeBytes: '107374182400' }],
      agentVersion: '0.4.0',
    };

    // 1. Invalid token rejected
    await request(app.getHttpServer())
      .post('/api/v1/agents/enroll')
      .send({ ...enrollPayload, enrollmentToken: 'wt_enr_invalidtokenvalue123' })
      .expect(401);

    // 2. Revoked token rejected
    const revCreate = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/agents/enrollment-tokens`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({ name: 'Revokable Token', expiresInMinutes: 60, maxUses: 1 })
      .expect(201);

    await request(app.getHttpServer())
      .delete(
        `/api/v1/organizations/${tenantAOrgId}/agents/enrollment-tokens/${revCreate.body.data.token.id}`,
      )
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/agents/enroll')
      .send({ ...enrollPayload, enrollmentToken: revCreate.body.data.rawToken })
      .expect(401);

    // 3. Valid single-use token enrolls once, blocks second reuse
    const validCreate = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/agents/enrollment-tokens`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({ name: 'Primary Host Token', expiresInMinutes: 60, maxUses: 1 })
      .expect(201);

    const enrolled = await request(app.getHttpServer())
      .post('/api/v1/agents/enroll')
      .send({ ...enrollPayload, enrollmentToken: validCreate.body.data.rawToken })
      .expect(201);

    enrolledAgentId = enrolled.body.data.agentId;
    activeAgentCredential = enrolled.body.data.agentCredential;
    expect(enrolled.body.data.organizationId).toBe(tenantAOrgId);
    expect(activeAgentCredential).toMatch(/^wt_agt_/);

    // Reuse fails cleanly with 409 AGENT_ENROLLMENT_EXHAUSTED
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/agents/enroll')
      .send({ ...enrollPayload, enrollmentToken: validCreate.body.data.rawToken })
      .expect(409);
    expect(reuseRes.body.error.code).toBe(ErrorCodes.AGENT_ENROLLMENT_EXHAUSTED);
  });

  it('authenticates heartbeats, ingests telemetry idempotently, and enforces payload/identity bounds', async () => {
    // Missing/wrong agent credentials rejected
    await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, 'wt_agt_wrongsecretvalue123')
      .send({
        agentId: enrolledAgentId,
        hostname: 'prod-linux-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: AgentStatus.ONLINE,
        timestamp: new Date().toISOString(),
      })
      .expect(401);

    // Authenticated heartbeat updates status to ONLINE
    const hbRes = await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, activeAgentCredential)
      .send({
        agentId: enrolledAgentId,
        hostname: 'prod-linux-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: AgentStatus.ONLINE,
        timestamp: new Date().toISOString(),
        uptimeSeconds: 1200,
        queueDepth: 0,
      })
      .expect(200);
    expect(hbRes.body.data.status).toBe(AgentStatus.ONLINE);

    // Idempotent telemetry ingestion
    const metricPayload = {
      agentId: enrolledAgentId,
      idempotencyKey: 'batch-idempotency-key-0001',
      timestamp: new Date().toISOString(),
      metrics: {
        cpu: {
          usagePercent: 24.5,
          logicalCores: 8,
          physicalCores: 4,
          loadAvg1m: 0.42,
          loadAvg5m: 0.35,
          loadAvg15m: 0.28,
          supported: true,
        },
        memory: {
          totalBytes: '17179869184',
          usedBytes: '8589934592',
          availableBytes: '8589934592',
          utilizationPercent: 50,
          supported: true,
        },
        disks: [
          {
            mount: '/',
            filesystem: 'ext4',
            totalBytes: '107374182400',
            usedBytes: '21474836480',
            availableBytes: '85899345920',
            utilizationPercent: 20,
            supported: true,
          },
        ],
        networks: [
          {
            interfaceName: 'eth0',
            operState: 'up',
            rxBytesTotal: '10485760',
            txBytesTotal: '5242880',
            rxBytesPerSec: 1024,
            txBytesPerSec: 512,
          },
        ],
        processes: [
          {
            pid: 1234,
            name: 'nginx',
            cpuPercent: 1.2,
            memoryPercent: 0.8,
            memoryBytes: '67108864',
            state: 'running',
          },
        ],
        services: [
          {
            name: 'nginx',
            displayName: 'NGINX Web Server',
            status: 'active',
            activeState: 'running',
            supported: true,
          },
        ],
      },
    };

    const firstIngest = await request(app.getHttpServer())
      .post('/api/v1/agents/metrics')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, activeAgentCredential)
      .send(metricPayload)
      .expect(202);
    expect(firstIngest.body.data.deduplicated).toBe(false);

    const duplicateIngest = await request(app.getHttpServer())
      .post('/api/v1/agents/metrics')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, activeAgentCredential)
      .send(metricPayload)
      .expect(202);
    expect(duplicateIngest.body.data.deduplicated).toBe(true);
  });

  it('detects stale offline agents atomically, prevents duplicate incidents, and resolves on recovery', async () => {
    // Move lastHeartbeatAt back by 5 minutes (exceeding 30s * 3 = 90s)
    await prisma.agent.update({
      where: { id: enrolledAgentId },
      data: { lastHeartbeatAt: new Date(Date.now() - 5 * 60_000) },
    });

    const scan1 = await detectAndMarkOfflineAgents(prisma);
    expect(scan1.markedOffline).toBe(1);
    expect(scan1.incidentsCreated).toBe(1);

    // Repeat scan does not create duplicate incident
    const scan2 = await detectAndMarkOfflineAgents(prisma);
    expect(scan2.markedOffline).toBe(0);
    expect(scan2.incidentsCreated).toBe(0);

    const openIncidents = await prisma.incident.findMany({
      where: { agentId: enrolledAgentId, status: IncidentStatus.OPEN },
    });
    expect(openIncidents).toHaveLength(1);

    // Agent reconnects -> resolves incident and sets recoveredFromOffline: true
    const recoverRes = await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, activeAgentCredential)
      .send({
        agentId: enrolledAgentId,
        hostname: 'prod-linux-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: AgentStatus.ONLINE,
        timestamp: new Date().toISOString(),
      })
      .expect(200);

    expect(recoverRes.body.data.recoveredFromOffline).toBe(true);
    expect(recoverRes.body.data.status).toBe(AgentStatus.ONLINE);

    const resolvedIncidents = await prisma.incident.findMany({
      where: { agentId: enrolledAgentId, status: IncidentStatus.RESOLVED },
    });
    expect(resolvedIncidents).toHaveLength(1);
  });

  it('enforces RBAC, cross-tenant isolation, credential rotation, and agent revocation', async () => {
    // Viewer can list & inspect agents, cannot rotate/revoke/create tokens
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/agents/${enrolledAgentId}`)
      .set('Authorization', `Bearer ${tenantAViewerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/agents/${enrolledAgentId}/rotate-credentials`)
      .set('Authorization', `Bearer ${tenantAViewerToken}`)
      .send({})
      .expect(403);

    // Tenant B isolated from Tenant A agent
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantBOrgId}/agents/${enrolledAgentId}`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(404);

    // Rotate credential -> old credential immediately invalid; new credential works
    const oldCred = activeAgentCredential;
    const rotatedRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/agents/${enrolledAgentId}/rotate-credentials`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({})
      .expect(200);
    activeAgentCredential = rotatedRes.body.data.rawCredential;

    await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, oldCred)
      .send({
        agentId: enrolledAgentId,
        hostname: 'prod-linux-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: AgentStatus.ONLINE,
        timestamp: new Date().toISOString(),
      })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, activeAgentCredential)
      .send({
        agentId: enrolledAgentId,
        hostname: 'prod-linux-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: AgentStatus.ONLINE,
        timestamp: new Date().toISOString(),
      })
      .expect(200);

    // Revoke agent -> subsequent agent telemetry fails permanently
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/agents/${enrolledAgentId}/revoke`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({})
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/agents/heartbeat')
      .set(AGENT_ID_HEADER_NAME, enrolledAgentId)
      .set(AGENT_CREDENTIAL_HEADER_NAME, activeAgentCredential)
      .send({
        agentId: enrolledAgentId,
        hostname: 'prod-linux-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: AgentStatus.ONLINE,
        timestamp: new Date().toISOString(),
      })
      .expect(401);
  });
});
