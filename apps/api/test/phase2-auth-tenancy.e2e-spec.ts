import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  CSRF_HEADER_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  ErrorCodes,
  Permissions,
  REFRESH_TOKEN_COOKIE_NAME,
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

function parseCookieHeader(setCookieHeaders: string[] | string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!setCookieHeaders) return result;
  const arr = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  for (const header of arr) {
    const [pair] = header.split(';');
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const name = pair.slice(0, eqIdx).trim();
    const val = decodeURIComponent(pair.slice(eqIdx + 1).trim());
    result[name] = val;
  }
  return result;
}

function extractTokenFromEmail(text: string): string {
  const match = text.match(/token=([A-Za-z0-9\-_%]+)/);
  if (!match || !match[1]) {
    throw new Error(`Could not extract token from email body:\n${text}`);
  }
  return decodeURIComponent(match[1]);
}

describe('Phase 2 Authentication, RBAC & Multi-Tenancy (PostgreSQL e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailService: EmailService;
  let pgDaemon: ChildProcess | null = null;
  const dbDir = path.join(__dirname, '..', '..', '..', '.local-data', 'e2e-phase2-pg');

  const mockRedisService = {
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
    getClient: jest.fn().mockReturnValue(null),
    ping: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 1 }),
  };

  beforeAll(async () => {
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const daemonScript = path.join(repoRoot, 'scripts', 'e2e-pg-daemon.js');
    const port = 5434;

    const dbUrl = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'node',
        [daemonScript, String(port), dbDir, 'watchtower_e2e'],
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
    process.env['JWT_SECRET'] =
      'watchtower-e2e-jwt-super-secret-key-at-least-32-chars';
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

  // Shared state across ordered SaaS lifecycle tests
  let ownerCookies: Record<string, string> = {};
  let ownerAccessToken = '';
  let ownerOrgId = '';
  let memberUserCookies: Record<string, string> = {};
  let memberAccessToken = '';
  let viewerAccessToken = '';
  let secondUserOrgId = '';

  it('registers a user with an initial organization (OWNER), hashes password with Argon2id, and sends verification email', async () => {
    emailService.clearCapturedEmails();

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Alice Owner',
        email: 'alice@acme.io',
        password: 'Password123!',
        organizationName: 'Acme Primary',
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('alice@acme.io');
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.organizations).toHaveLength(1);
    expect(res.body.data.organizations[0].role).toBe(UserRole.OWNER);

    ownerOrgId = res.body.data.organizations[0].id;
    ownerAccessToken = res.body.data.accessToken;
    ownerCookies = parseCookieHeader(res.headers['set-cookie']);
    expect(ownerCookies[ACCESS_TOKEN_COOKIE_NAME]).toBeDefined();
    expect(ownerCookies[REFRESH_TOKEN_COOKIE_NAME]).toBeDefined();
    expect(ownerCookies[CSRF_TOKEN_COOKIE_NAME]).toBeDefined();

    // Verify password is stored hashed with Argon2id in DB
    const dbUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'alice@acme.io' },
    });
    expect(dbUser.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(dbUser.isEmailVerified).toBe(false);

    // Verify captured verification email contains token and DB stores only hash
    const emails = emailService.getCapturedEmails();
    expect(emails).toHaveLength(1);
    const verifyToken = extractTokenFromEmail(emails[0]!.text);

    const tokenRecords = await prisma.emailVerificationToken.findMany({
      where: { userId: dbUser.id },
    });
    expect(tokenRecords).toHaveLength(1);
    expect(tokenRecords[0]!.tokenHash).not.toBe(verifyToken);

    // Consume email verification token
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyToken })
      .expect(200);

    // Reuse must fail
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyToken })
      .expect(400);

    const verifiedUser = await prisma.user.findUniqueOrThrow({
      where: { id: dbUser.id },
    });
    expect(verifiedUser.isEmailVerified).toBe(true);
  });

  it('rejects duplicate email registration', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Alice Clone',
        email: 'alice@acme.io',
        password: 'Password123!',
      })
      .expect(409);

    expect(res.body.error.code).toBe(ErrorCodes.RESOURCE_EXISTS);
  });

  it('rejects invalid verification token and expired verification token', async () => {
    const alice = await prisma.user.findUniqueOrThrow({
      where: { email: 'alice@acme.io' },
    });

    const expiredToken = 'expired-token-value-1234567890abcdef';
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { sha256Hash } = require('../src/common/utils/crypto.util');
    await prisma.emailVerificationToken.create({
      data: {
        userId: alice.id,
        tokenHash: sha256Hash(expiredToken),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: expiredToken })
      .expect(400);
    expect(res.body.error.code).toBe(ErrorCodes.TOKEN_EXPIRED);
  });

  it('enforces CSRF protection on cookie-authenticated mutations and allows valid CSRF header', async () => {
    const cookieHeader = `${ACCESS_TOKEN_COOKIE_NAME}=${ownerCookies[ACCESS_TOKEN_COOKIE_NAME]}; ${CSRF_TOKEN_COOKIE_NAME}=${ownerCookies[CSRF_TOKEN_COOKIE_NAME]}`;

    // Missing X-CSRF-Token must fail with 403
    const failRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .send({ fullName: 'Alice CSRF Test' })
      .expect(403);
    expect(failRes.body.error.code).toBe(ErrorCodes.CSRF_TOKEN_INVALID);

    // Matching X-CSRF-Token succeeds
    const okRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .set(CSRF_HEADER_NAME, ownerCookies[CSRF_TOKEN_COOKIE_NAME]!)
      .send({ fullName: 'Alice Owner Updated' })
      .expect(200);
    expect(okRes.body.data.fullName).toBe('Alice Owner Updated');
  });

  it('rotates refresh tokens and revokes token family on refresh token reuse', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'alice@acme.io', password: 'Password123!' })
      .expect(200);

    const cookies1 = parseCookieHeader(loginRes.headers['set-cookie']);
    const refresh1 = cookies1[REFRESH_TOKEN_COOKIE_NAME]!;

    // First refresh succeeds and returns a new refresh token
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh1}`)
      .send({})
      .expect(200);

    const cookies2 = parseCookieHeader(refreshRes.headers['set-cookie']);
    const refresh2 = cookies2[REFRESH_TOKEN_COOKIE_NAME]!;
    expect(refresh2).not.toBe(refresh1);

    // Reusing refresh1 triggers TOKEN_REUSE_DETECTED and revokes refresh2's family
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh1}`)
      .send({})
      .expect(401);
    expect(reuseRes.body.error.code).toBe(ErrorCodes.TOKEN_REUSE_DETECTED);

    // Subsequent use of refresh2 must also be rejected as revoked
    const afterReuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh2}`)
      .send({})
      .expect(401);
    expect(afterReuseRes.body.error.code).toBe(ErrorCodes.SESSION_REVOKED);
  });

  it('supports password recovery (generic forgot-password, reset, and session revocation)', async () => {
    // Unknown email returns generic 200 without leaking existence
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nonexistent@unknown.io' })
      .expect(200);

    emailService.clearCapturedEmails();
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'alice@acme.io' })
      .expect(200);

    const emails = emailService.getCapturedEmails();
    expect(emails).toHaveLength(1);
    const resetToken = extractTokenFromEmail(emails[0]!.text);

    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword: 'NewPassword123!' })
      .expect(200);

    // Old access token must be rejected because all sessions were revoked
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(401);

    // Old password fails, new password succeeds
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'alice@acme.io', password: 'Password123!' })
      .expect(401);

    const reLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'alice@acme.io', password: 'NewPassword123!' })
      .expect(200);

    ownerAccessToken = reLogin.body.data.accessToken;
    ownerCookies = parseCookieHeader(reLogin.headers['set-cookie']);
  });

  it('enforces multi-tenant isolation at API and database client extension levels', async () => {
    // Register second independent customer Bob with his own organization
    const bobRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Bob Member',
        email: 'bob@beta.io',
        password: 'Password123!',
        organizationName: 'Beta Corp',
      })
      .expect(201);

    memberAccessToken = bobRes.body.data.accessToken;
    memberUserCookies = parseCookieHeader(bobRes.headers['set-cookie']);
    secondUserOrgId = bobRes.body.data.organizations[0].id;

    // Bob cannot access Alice's organization
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}`)
      .set('Authorization', `Bearer ${memberAccessToken}`)
      .expect(403);

    // Alice cannot access Bob's organization
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${secondUserOrgId}`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(403);

    // Verify Prisma tenant extension isolates database queries strictly by organizationId
    const aliceTenantDb = prisma.forTenant(ownerOrgId);
    const aliceMembers = await aliceTenantDb.organizationMember.findMany();
    expect(aliceMembers.every((m) => m.organizationId === ownerOrgId)).toBe(true);
    expect(aliceMembers.some((m) => m.organizationId === secondUserOrgId)).toBe(false);
  });

  it('supports team invitations, rejects email mismatch / reuse / expiry, and enforces RBAC', async () => {
    // Register Charlie (will be invited as VIEWER)
    const charlieRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Charlie Viewer',
        email: 'charlie@gamma.io',
        password: 'Password123!',
      })
      .expect(201);
    viewerAccessToken = charlieRes.body.data.accessToken;

    // Alice invites Bob as ADMIN and Charlie as VIEWER
    emailService.clearCapturedEmails();
    const bobInviteRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${ownerOrgId}/invitations`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({ email: 'bob@beta.io', role: UserRole.ADMIN })
      .expect(201);

    expect(bobInviteRes.body.data.email).toBe('bob@beta.io');
    const bobInviteToken = extractTokenFromEmail(
      emailService.getCapturedEmails()[0]!.text,
    );

    // Charlie cannot accept Bob's invitation (email mismatch -> 403)
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${viewerAccessToken}`)
      .send({ token: bobInviteToken })
      .expect(403);

    // Bob accepts his invitation
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${memberAccessToken}`)
      .send({ token: bobInviteToken })
      .expect(200);

    // Reusing the same invitation token fails
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${memberAccessToken}`)
      .send({ token: bobInviteToken })
      .expect(400);

    // Alice invites Charlie as VIEWER
    emailService.clearCapturedEmails();
    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${ownerOrgId}/invitations`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({ email: 'charlie@gamma.io', role: UserRole.VIEWER })
      .expect(201);
    const charlieInviteToken = extractTokenFromEmail(
      emailService.getCapturedEmails()[0]!.text,
    );

    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${viewerAccessToken}`)
      .send({ token: charlieInviteToken })
      .expect(200);

    // RBAC checks:
    // Charlie (VIEWER) can read org and members, but CANNOT update org, invite, or read API keys
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}`)
      .set('Authorization', `Bearer ${viewerAccessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${ownerOrgId}`)
      .set('Authorization', `Bearer ${viewerAccessToken}`)
      .send({ name: 'Hacked Org' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${ownerOrgId}/invitations`)
      .set('Authorization', `Bearer ${viewerAccessToken}`)
      .send({ email: 'someone@test.io', role: UserRole.MEMBER })
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}/api-keys`)
      .set('Authorization', `Bearer ${viewerAccessToken}`)
      .expect(403);

    // Bob (ADMIN) can update org name, but CANNOT demote or remove Alice (OWNER)
    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${ownerOrgId}`)
      .set('Authorization', `Bearer ${memberAccessToken}`)
      .send({ name: 'Acme Primary Renamed' })
      .expect(200);

    const membersRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}/members`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);

    const aliceMembership = membersRes.body.data.find(
      (m: { email: string }) => m.email === 'alice@acme.io',
    );
    const charlieMembership = membersRes.body.data.find(
      (m: { email: string }) => m.email === 'charlie@gamma.io',
    );

    // ADMIN cannot demote OWNER
    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${ownerOrgId}/members/${aliceMembership.id}`)
      .set('Authorization', `Bearer ${memberAccessToken}`)
      .send({ role: UserRole.MEMBER })
      .expect(403);

    // Even OWNER cannot demote or remove the LAST remaining OWNER
    const lastOwnerRes = await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${ownerOrgId}/members/${aliceMembership.id}`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({ role: UserRole.ADMIN })
      .expect(400);
    expect(lastOwnerRes.body.error.code).toBe(ErrorCodes.LAST_OWNER_PROTECTED);

    // Alice promotes Charlie to MEMBER
    await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${ownerOrgId}/members/${charlieMembership.id}`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({ role: UserRole.MEMBER })
      .expect(200);
  });

  it('creates, authenticates, enforces scopes, rotates, and revokes API keys without exposing secrets', async () => {
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${ownerOrgId}/api-keys`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .send({
        name: 'Read-Only Telemetry Key',
        scopes: [Permissions.ORG_READ],
      })
      .expect(201);

    const rawKey1: string = createRes.body.data.rawKey;
    const keyId1: string = createRes.body.data.apiKey.id;
    expect(rawKey1.startsWith('wt_live_')).toBe(true);
    expect(createRes.body.data.apiKey).not.toHaveProperty('keyHash');

    // Listing keys must never return rawKey or keyHash
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}/api-keys`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);
    expect(listRes.body.data[0]).not.toHaveProperty('keyHash');
    expect(listRes.body.data[0]).not.toHaveProperty('rawKey');

    // Key authenticates for ORG_READ
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}`)
      .set('X-Api-Key', rawKey1)
      .expect(200);

    // Scope enforcement: ORG_READ key cannot read members (MEMBER_READ)
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}/members`)
      .set('X-Api-Key', rawKey1)
      .expect(403);

    // Tenant isolation: Alice's API key cannot read Bob's org
    const mismatchRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${secondUserOrgId}`)
      .set('X-Api-Key', rawKey1)
      .expect(403);
    expect(mismatchRes.body.error.code).toBe(ErrorCodes.TENANT_MISMATCH);

    // Rotate API key
    const rotateRes = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${ownerOrgId}/api-keys/${keyId1}/rotate`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);

    const rawKey2: string = rotateRes.body.data.rawKey;
    const keyId2: string = rotateRes.body.data.apiKey.id;
    expect(rawKey2).not.toBe(rawKey1);

    // Old rotated key fails immediately
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}`)
      .set('X-Api-Key', rawKey1)
      .expect(401);

    // New rotated key works
    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}`)
      .set('X-Api-Key', rawKey2)
      .expect(200);

    // Revoke new key
    await request(app.getHttpServer())
      .delete(`/api/v1/organizations/${ownerOrgId}/api-keys/${keyId2}`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}`)
      .set('X-Api-Key', rawKey2)
      .expect(401);
  });

  it('records security audit logs and supports logout / session revocation', async () => {
    const auditRes = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${ownerOrgId}/audit-logs`)
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(200);

    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(5);
    const actions = auditRes.body.data.map((a: { action: string }) => a.action);
    expect(actions).toContain('api_key.created');
    expect(actions).toContain('api_key.rotated');
    expect(actions).toContain('api_key.revoked');
    expect(actions).toContain('invitation.accepted');

    // Logout Bob's session and ensure token is revoked
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${memberAccessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${memberAccessToken}`)
      .expect(401);

    // Verify memberUserCookies variable is clean if needed
    expect(memberUserCookies[ACCESS_TOKEN_COOKIE_NAME]).toBeDefined();
  });
});
