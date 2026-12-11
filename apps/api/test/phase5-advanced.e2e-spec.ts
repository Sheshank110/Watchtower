import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { evaluateStaleApplicationsAndJobs } from '@watchtower/monitoring';
import {
  APPLICATION_KEY_HEADER_NAME,
  ApplicationEnvironment,
  ApplicationHealthStatus,
  EquipmentCategory,
  IntegrationCategory,
  IntegrationHealthStatus,
  IOT_DEVICE_KEY_HEADER_NAME,
  IoTProtocol,
  JobRunStatus,
  NetworkDeviceType,
  SecurityEventCategory,
  SecuritySeverity,
  SnmpAuthProtocol,
  SnmpPrivProtocol,
  SnmpSecurityLevel,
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

describe('Phase 5 Advanced Monitoring & Integration Platform (PostgreSQL e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailService: EmailService;
  let pgDaemon: ChildProcess | null = null;
  const dbDir = path.join(__dirname, '..', '..', '..', '.local-data', 'e2e-phase5-pg');

  const mockRedisService = {
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
    getClient: jest.fn().mockReturnValue(null),
    ping: jest.fn().mockResolvedValue({ status: 'down', message: 'mocked offline for e2e' }),
  };

  beforeAll(async () => {
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const daemonScript = path.join(repoRoot, 'scripts', 'e2e-pg-daemon.js');
    const port = 5437;

    const dbUrl = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'node',
        [daemonScript, String(port), dbDir, 'watchtower_e2e_p5'],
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

  it('sets up Tenant A (Owner + Viewer) and Tenant B (Owner)', async () => {
    const ownerA = await registerVerifyAndLogin({
      email: 'owner-a-p5@watchtower.local',
      fullName: 'Phase5 Owner A',
      organizationName: 'Acme Infra Org',
    });
    tenantAOwnerToken = ownerA.accessToken;
    tenantAOrgId = ownerA.orgId;

    const viewerA = await registerVerifyAndLogin({
      email: 'viewer-a-p5@watchtower.local',
      fullName: 'Phase5 Viewer A',
      organizationName: 'Viewer Sandbox Org',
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
      email: 'owner-b-p5@watchtower.local',
      fullName: 'Phase5 Owner B',
      organizationName: 'Beta Isolated Org',
    });
    tenantBOwnerToken = ownerB.accessToken;
    tenantBOrgId = ownerB.orgId;
  });

  it('supports Stage A & B: Application heartbeats, stale detection, background jobs, RBAC & tenant isolation', async () => {
    // VIEWER cannot register an application
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/applications`)
      .set('Authorization', `Bearer ${tenantAViewerToken}`)
      .send({ name: 'unauthorized-app', environment: ApplicationEnvironment.PRODUCTION })
      .expect(403);

    // OWNER registers application
    const appRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/applications`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'billing-core',
        environment: ApplicationEnvironment.PRODUCTION,
        version: '2.1.0',
        heartbeatIntervalSeconds: 30,
        failureThreshold: 2,
      })
      .expect(201);

    const appId = appRes.body.data.application.id as string;
    const rawAppKey = appRes.body.data.rawApiKey as string;
    expect(rawAppKey).toMatch(/^wt_app_/);

    // Invalid application key rejected
    await request(app.getHttpServer())
      .post(`/api/v1/applications/${appId}/heartbeat`)
      .set(APPLICATION_KEY_HEADER_NAME, 'wt_app_invalidkey123456')
      .send({ status: ApplicationHealthStatus.HEALTHY })
      .expect(401);

    // Valid heartbeat accepted -> HEALTHY
    await request(app.getHttpServer())
      .post(`/api/v1/applications/${appId}/heartbeat`)
      .set(APPLICATION_KEY_HEADER_NAME, rawAppKey)
      .send({ status: ApplicationHealthStatus.HEALTHY, version: '2.1.1' })
      .expect(200);

    // Background job registered & failure event triggers incident, completion resolves it
    await request(app.getHttpServer())
      .post(`/api/v1/applications/${appId}/jobs`)
      .set(APPLICATION_KEY_HEADER_NAME, rawAppKey)
      .send({
        jobKey: 'invoice-sync',
        name: 'Nightly Invoice Sync',
        category: 'billing',
        failureThreshold: 1,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/applications/${appId}/jobs/events`)
      .set(APPLICATION_KEY_HEADER_NAME, rawAppKey)
      .send({
        jobKey: 'invoice-sync',
        status: JobRunStatus.FAILED,
        errorMessage: 'Upstream gateway timeout',
      })
      .expect(202);

    const midDetail = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/applications/${appId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    expect(midDetail.body.data.application.healthStatus).toBe(ApplicationHealthStatus.HEALTHY);
    expect(midDetail.body.data.incidents.some((i: { status: string }) => i.status === 'OPEN')).toBe(
      true,
    );

    await request(app.getHttpServer())
      .post(`/api/v1/applications/${appId}/jobs/events`)
      .set(APPLICATION_KEY_HEADER_NAME, rawAppKey)
      .send({
        jobKey: 'invoice-sync',
        status: JobRunStatus.COMPLETED,
        durationMs: 320,
      })
      .expect(202);

    // Stale heartbeat detection transition
    const scanSummary = await evaluateStaleApplicationsAndJobs(
      prisma,
      new Date(Date.now() + 180_000),
    );
    expect(scanSummary.applicationsMarkedDown).toBeGreaterThanOrEqual(1);

    // Cross-tenant isolation: Tenant B cannot inspect Tenant A's app
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/applications/${appId}`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(403);
  });

  it('supports Stage C & D: Network devices enforce SNMPv3 default, encrypt secrets, and redact them from responses', async () => {
    // SNMPv2c rejected unless explicitly opted in
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/network-devices`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'legacy-switch',
        deviceType: NetworkDeviceType.SWITCH,
        ipAddress: '203.0.113.10',
        snmpVersion: 'v2c',
        snmpCommunity: 'public',
        authorizedDeviceConfirmed: true,
      })
      .expect(400);

    // Private loopback IP blocked by default SSRF guard
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/network-devices`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'loopback-switch',
        deviceType: NetworkDeviceType.SWITCH,
        ipAddress: '127.0.0.1',
        snmpVersion: 'v3',
        snmpSecurityLevel: SnmpSecurityLevel.AUTH_PRIV,
        snmpUsername: 'watchtower_ro',
        snmpAuthProtocol: SnmpAuthProtocol.SHA256,
        snmpAuthPassphrase: 'authpassword123',
        snmpPrivProtocol: SnmpPrivProtocol.AES,
        snmpPrivPassphrase: 'privpassword123',
        authorizedDeviceConfirmed: true,
      })
      .expect(400);

    // Valid authorized SNMPv3 device stored with encrypted passphrases
    const created = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/network-devices`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'core-router-eu',
        deviceType: NetworkDeviceType.ROUTER,
        vendor: 'Juniper',
        ipAddress: '93.184.216.34',
        snmpVersion: 'v3',
        snmpSecurityLevel: SnmpSecurityLevel.AUTH_PRIV,
        snmpUsername: 'watchtower_ro',
        snmpAuthProtocol: SnmpAuthProtocol.SHA256,
        snmpAuthPassphrase: 'super-secret-auth-key',
        snmpPrivProtocol: SnmpPrivProtocol.AES,
        snmpPrivPassphrase: 'super-secret-priv-key',
        authorizedDeviceConfirmed: true,
      })
      .expect(201);

    const deviceId = created.body.data.id as string;
    const responseJson = JSON.stringify(created.body);
    expect(responseJson).not.toContain('super-secret-auth-key');
    expect(responseJson).not.toContain('super-secret-priv-key');

    const dbRow = await prisma.networkDevice.findUnique({ where: { id: deviceId } });
    expect(dbRow?.snmpAuthPassEnc).toMatch(/^enc:v1:/);
    expect(dbRow?.snmpAuthPassEnc).not.toContain('super-secret-auth-key');

    // Cross-tenant isolation
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/network-devices/${deviceId}`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(403);
  });

  it('supports Stage E & F: Security event normalization, secret redaction, threshold detection & cooldown deduplication', async () => {
    const rulesRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/security-rules`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    expect(rulesRes.body.data.length).toBeGreaterThanOrEqual(7);

    // Emit 5 repeated failed auth events with sensitive metadata -> should redact secrets & trigger 1 detection
    for (let i = 0; i < 5; i += 1) {
      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${tenantAOrgId}/security-events`)
        .set('Authorization', `Bearer ${tenantAOwnerToken}`)
        .send({
          source: 'customer-idp',
          category: SecurityEventCategory.AUTHENTICATION,
          eventType: 'AUTH_LOGIN_FAILED',
          severity: SecuritySeverity.HIGH,
          description: `Failed login attempt #${i + 1}`,
          dedupeKey: `idp-fail-${i}`,
          metadata: { password: 'should-be-redacted', attempt: i + 1 },
        })
        .expect(201);
    }

    const eventsRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/security-events`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    const firstEv = eventsRes.body.data[0];
    expect(firstEv.metadata?.password).toBe('[REDACTED]');

    const detectionsRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/security-detections`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    expect(detectionsRes.body.data.length).toBe(1);

    // Tenant B has zero visibility into Tenant A's security events
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/security-events`)
      .set('Authorization', `Bearer ${tenantBOwnerToken}`)
      .expect(403);
    expect(tenantBOrgId).toBeTruthy();
  });

  it('supports Stage G & H: Read-only IoT/IP Camera telemetry, topic isolation, key auth & incident recovery', async () => {
    const deviceCreate = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/iot-devices`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        name: 'lobby-axis-cam-01',
        deviceType: 'Axis-P3245',
        category: EquipmentCategory.IP_CAMERA,
        protocol: IoTProtocol.MQTT,
        mqttTopic: 'tenants/acme/lobby-cam-01/health',
      })
      .expect(201);

    const deviceId = deviceCreate.body.data.device.id as string;
    const rawKey = deviceCreate.body.data.rawDeviceKey as string;
    expect(rawKey).toMatch(/^wt_iot_/);

    // Reject unauthorized MQTT topic
    await request(app.getHttpServer())
      .post(`/api/v1/iot-devices/${deviceId}/telemetry`)
      .set(IOT_DEVICE_KEY_HEADER_NAME, rawKey)
      .send({
        topic: 'tenants/other-org/cam/health',
        status: 'OK',
        readings: [{ metric: 'sensor_temp_c', value: 41.2, unit: 'C' }],
      })
      .expect(403);

    // Accept authorized ERROR telemetry -> opens incident
    await request(app.getHttpServer())
      .post(`/api/v1/iot-devices/${deviceId}/telemetry`)
      .set(IOT_DEVICE_KEY_HEADER_NAME, rawKey)
      .send({
        topic: 'tenants/acme/lobby-cam-01/health',
        status: 'ERROR',
        readings: [{ metric: 'ir_illuminator_ok', value: false }],
      })
      .expect(202);

    const errorDetail = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/iot-devices/${deviceId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    expect(errorDetail.body.data.incidents.some((i: { status: string }) => i.status === 'OPEN')).toBe(
      true,
    );

    // Recover on OK telemetry
    await request(app.getHttpServer())
      .post(`/api/v1/iot-devices/${deviceId}/telemetry`)
      .set(IOT_DEVICE_KEY_HEADER_NAME, rawKey)
      .send({
        topic: 'tenants/acme/lobby-cam-01/health',
        status: 'OK',
        readings: [{ metric: 'ir_illuminator_ok', value: true }],
      })
      .expect(202);

    const recoveredDetail = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${tenantAOrgId}/iot-devices/${deviceId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    expect(recoveredDetail.body.data.device.isOnline).toBe(true);
    expect(
      recoveredDetail.body.data.incidents.every((i: { status: string }) => i.status === 'RESOLVED'),
    ).toBe(true);
  });

  it('supports Stage I: External Integration encryption, explicit Test Fixture labeling, connectivity test & revocation', async () => {
    const createInt = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/integrations`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .send({
        vendor: 'Watchtower Sandbox Vendor',
        name: 'ups-fixture-adapter',
        category: IntegrationCategory.WEBHOOK_FIXTURE,
        authMethod: 'BEARER_TOKEN',
        isTestFixture: true,
        config: { rack: 'B12' },
        credentialSecret: 'vendor-bearer-secret-999',
      })
      .expect(201);

    const integrationId = createInt.body.data.id as string;
    expect(createInt.body.data.isTestFixture).toBe(true);
    expect(JSON.stringify(createInt.body)).not.toContain('vendor-bearer-secret-999');

    const dbInt = await prisma.integration.findUnique({ where: { id: integrationId } });
    expect(dbInt?.credentialEnc).toMatch(/^enc:v1:/);
    expect(dbInt?.credentialEnc).not.toContain('vendor-bearer-secret-999');

    const testRun = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${tenantAOrgId}/integrations/${integrationId}/test`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    expect(testRun.body.data.result.ok).toBe(true);
    expect(testRun.body.data.integration.healthStatus).toBe(IntegrationHealthStatus.HEALTHY);

    await request(app.getHttpServer())
      .delete(`/api/v1/organizations/${tenantAOrgId}/integrations/${integrationId}`)
      .set('Authorization', `Bearer ${tenantAOwnerToken}`)
      .expect(200);

    const revokedDb = await prisma.integration.findUnique({ where: { id: integrationId } });
    expect(revokedDb?.credentialEnc).toBeNull();
    expect(revokedDb?.healthStatus).toBe(IntegrationHealthStatus.DISABLED);
  });
});
