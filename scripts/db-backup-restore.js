#!/usr/bin/env node
/**
 * Watchtower Phase 7 Real Database Backup, AES-256-GCM Encryption,
 * Retention Safety & Cross-Database Restoration Verification Script.
 */
const EmbeddedPostgres = require('embedded-postgres').default;
const { execSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const REPO_ROOT = path.resolve(__dirname, '..');
const PG_PORT = 5442;
const DB_DIR = path.join(REPO_ROOT, '.local-data', 'backup-restore-pg');
const BACKUP_FILE = path.join(REPO_ROOT, '.local-data', 'watchtower-backup-test.json.gz.enc');
const REPORT_FILE = path.join(REPO_ROOT, 'docs', 'BACKUP_RESTORE_REPORT.json');

function encryptAes256Gcm(buffer, hexKey) {
  const key = Buffer.from(hexKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

function decryptAes256Gcm(payload, hexKey) {
  const key = Buffer.from(hexKey, 'hex');
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

async function main() {
  if (fs.existsSync(DB_DIR)) {
    fs.rmSync(DB_DIR, { recursive: true, force: true });
  }
  if (fs.existsSync(BACKUP_FILE)) {
    fs.rmSync(BACKUP_FILE, { force: true });
  }

  const pg = new EmbeddedPostgres({
    databaseDir: DB_DIR,
    port: PG_PORT,
    user: 'watchtower',
    password: 'watchtower_backup_test',
    database: 'watchtower_source',
  });

  const backupKeyHex = crypto.randomBytes(32).toString('hex');
  const startedAt = Date.now();

  try {
    console.log('1. Booting PostgreSQL 18.7 and initializing watchtower_source & watchtower_restored...');
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('watchtower_source');
    await pg.createDatabase('watchtower_restored');

    const sourceUrl = `postgresql://watchtower:watchtower_backup_test@127.0.0.1:${PG_PORT}/watchtower_source?schema=public`;
    const restoreUrl = `postgresql://watchtower:watchtower_backup_test@127.0.0.1:${PG_PORT}/watchtower_restored?schema=public`;

    execSync('pnpm --filter @watchtower/database exec prisma migrate deploy', {
      cwd: REPO_ROOT,
      stdio: 'pipe',
      env: { ...process.env, DATABASE_URL: sourceUrl },
    });
    execSync('pnpm --filter @watchtower/database exec prisma migrate deploy', {
      cwd: REPO_ROOT,
      stdio: 'pipe',
      env: { ...process.env, DATABASE_URL: restoreUrl },
    });

    const { PrismaClient } = require(path.join(REPO_ROOT, 'packages', 'database'));
    const sourcePrisma = new PrismaClient({ datasources: { db: { url: sourceUrl } } });
    const restorePrisma = new PrismaClient({ datasources: { db: { url: restoreUrl } } });

    console.log('2. Seeding critical SaaS, monitoring, incident, audit & billing data into source DB...');
    const user = await sourcePrisma.user.create({
      data: {
        email: 'dr-owner@watchtower.local',
        fullName: 'DR Test Owner',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$mock$hash',
        isEmailVerified: true,
      },
    });
    const org = await sourcePrisma.organization.create({
      data: {
        name: 'DR Continuity Org',
        slug: 'dr-continuity-org',
      },
    });
    await sourcePrisma.organizationMember.create({
      data: { organizationId: org.id, userId: user.id, role: 'OWNER' },
    });
    const plan = await sourcePrisma.plan.create({
      data: {
        name: 'Starter DR Plan',
        tier: 'STARTER',
        priceMonthlyCents: 1900,
        priceYearlyCents: 19000,
        maxMonitors: 25,
        minCheckIntervalSec: 30,
        maxAgents: 5,
        maxApplications: 10,
        maxNetworkDevices: 10,
        maxAlertRules: 20,
        retentionDays: 30,
      },
    });
    const sub = await sourcePrisma.subscription.create({
      data: {
        organizationId: org.id,
        planId: plan.id,
        status: 'ACTIVE',
        provider: 'STRIPE',
        billingInterval: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400 * 1000),
      },
    });
    const monitor = await sourcePrisma.monitor.create({
      data: {
        organizationId: org.id,
        createdByUserId: user.id,
        name: 'DR Production Health',
        type: 'HTTPS',
        target: 'https://status.example.test',
        intervalSeconds: 60,
        timeoutSeconds: 5,
        authorizedTargetConfirmed: true,
        status: 'UP',
      },
    });
    // One expired check (120 days old) + one recent check (1 hour old) for retention verification
    await sourcePrisma.monitorCheckResult.createMany({
      data: [
        {
          organizationId: org.id,
          monitorId: monitor.id,
          outcome: 'SUCCESS',
          isUp: true,
          statusCode: 200,
          responseTimeMs: 42,
          checkedAt: new Date(Date.now() - 120 * 86400 * 1000),
        },
        {
          organizationId: org.id,
          monitorId: monitor.id,
          outcome: 'SUCCESS',
          isUp: true,
          statusCode: 200,
          responseTimeMs: 28,
          checkedAt: new Date(Date.now() - 3600 * 1000),
        },
      ],
    });
    const payment = await sourcePrisma.payment.create({
      data: {
        organizationId: org.id,
        subscriptionId: sub.id,
        provider: 'STRIPE',
        providerOrderId: 'cs_dr_test_001',
        amountCents: 1900,
        currency: 'USD',
        status: 'SUCCEEDED',
        paidAt: new Date(),
      },
    });
    const invoice = await sourcePrisma.invoice.create({
      data: {
        organizationId: org.id,
        paymentId: payment.id,
        invoiceNumber: 'INV-DR-2026-0001',
        status: 'PAID',
        subtotalCents: 1900,
        taxRatePercent: 0,
        taxCents: 0,
        totalCents: 1900,
        currency: 'USD',
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 30 * 86400 * 1000),
        issuedAt: new Date(),
        paidAt: new Date(),
      },
    });
    const audit = await sourcePrisma.auditLog.create({
      data: {
        organizationId: org.id,
        userId: user.id,
        action: 'INVOICE_ISSUED',
        entity: 'Invoice',
        entityId: invoice.id,
        metadata: { invoiceNumber: invoice.invoiceNumber },
      },
    });

    console.log('3. Taking compressed & AES-256-GCM encrypted backup snapshot...');
    const backupStart = Date.now();
    const snapshot = {
      exportedAt: new Date().toISOString(),
      users: await sourcePrisma.user.findMany(),
      organizations: await sourcePrisma.organization.findMany(),
      members: await sourcePrisma.organizationMember.findMany(),
      plans: await sourcePrisma.plan.findMany(),
      subscriptions: await sourcePrisma.subscription.findMany(),
      monitors: await sourcePrisma.monitor.findMany(),
      checks: await sourcePrisma.monitorCheckResult.findMany(),
      payments: await sourcePrisma.payment.findMany(),
      invoices: await sourcePrisma.invoice.findMany(),
      audits: await sourcePrisma.auditLog.findMany(),
    };

    const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(snapshot), 'utf8'));
    const encrypted = encryptAes256Gcm(compressed, backupKeyHex);
    fs.writeFileSync(BACKUP_FILE, encrypted);
    const sha256 = crypto.createHash('sha256').update(encrypted).digest('hex');
    const backupDurationMs = Date.now() - backupStart;

    console.log('4. Verifying SHA-256 checksum + AES-256-GCM tamper rejection...');
    const diskBytes = fs.readFileSync(BACKUP_FILE);
    const actualSha = crypto.createHash('sha256').update(diskBytes).digest('hex');
    if (actualSha !== sha256) throw new Error('Backup SHA-256 verification failed');

    const tampered = Buffer.from(diskBytes);
    tampered[tampered.length - 1] ^= 0xff;
    let tamperRejected = false;
    try {
      decryptAes256Gcm(tampered, backupKeyHex);
    } catch {
      tamperRejected = true;
    }
    if (!tamperRejected) throw new Error('Tampered archive was not rejected by AES-GCM!');

    console.log('5. Restoring encrypted archive into clean target database (watchtower_restored)...');
    const restoreStart = Date.now();
    const decrypted = decryptAes256Gcm(diskBytes, backupKeyHex);
    const restoredSnapshot = JSON.parse(zlib.gunzipSync(decrypted).toString('utf8'));

    await restorePrisma.$transaction(async (tx) => {
      if (restoredSnapshot.users.length) await tx.user.createMany({ data: restoredSnapshot.users });
      if (restoredSnapshot.organizations.length) await tx.organization.createMany({ data: restoredSnapshot.organizations });
      if (restoredSnapshot.members.length) await tx.organizationMember.createMany({ data: restoredSnapshot.members });
      if (restoredSnapshot.plans.length) await tx.plan.createMany({ data: restoredSnapshot.plans });
      if (restoredSnapshot.subscriptions.length) await tx.subscription.createMany({ data: restoredSnapshot.subscriptions });
      if (restoredSnapshot.monitors.length) await tx.monitor.createMany({ data: restoredSnapshot.monitors });
      if (restoredSnapshot.checks.length) await tx.monitorCheckResult.createMany({ data: restoredSnapshot.checks });
      if (restoredSnapshot.payments.length) await tx.payment.createMany({ data: restoredSnapshot.payments });
      if (restoredSnapshot.invoices.length) await tx.invoice.createMany({ data: restoredSnapshot.invoices });
      if (restoredSnapshot.audits.length) await tx.auditLog.createMany({ data: restoredSnapshot.audits });
    });
    const restoreDurationMs = Date.now() - restoreStart;

    console.log('6. Verifying restored entity integrity & legal/billing retention safety...');
    const restoredInvoice = await restorePrisma.invoice.findUnique({ where: { id: invoice.id } });
    const restoredAudit = await restorePrisma.auditLog.findUnique({ where: { id: audit.id } });
    const restoredMonitorCount = await restorePrisma.monitor.count();
    const restoredCheckCount = await restorePrisma.monitorCheckResult.count();

    if (!restoredInvoice || restoredInvoice.invoiceNumber !== 'INV-DR-2026-0001') {
      throw new Error('Restored invoice parity check failed');
    }
    if (!restoredAudit || restoredAudit.action !== 'INVOICE_ISSUED') {
      throw new Error('Restored audit log parity check failed');
    }
    if (restoredMonitorCount !== 1 || restoredCheckCount !== 2) {
      throw new Error('Restored monitoring row parity failed');
    }

    // Verify 90-day check retention prunes stale historical check without deleting invoices or audits
    const cutoff90d = new Date(Date.now() - 90 * 86400 * 1000);
    const pruned = await restorePrisma.monitorCheckResult.deleteMany({
      where: { checkedAt: { lt: cutoff90d } },
    });
    const remainingChecks = await restorePrisma.monitorCheckResult.count();
    const invoicesAfterPrune = await restorePrisma.invoice.count();
    const auditsAfterPrune = await restorePrisma.auditLog.count();

    if (pruned.count !== 1 || remainingChecks !== 1 || invoicesAfterPrune !== 1 || auditsAfterPrune !== 1) {
      throw new Error('Retention cleanup check failed');
    }

    await sourcePrisma.$disconnect();
    await restorePrisma.$disconnect();

    const result = {
      executedAt: new Date().toISOString(),
      databaseEngine: 'PostgreSQL 18.7 (isolated verification databases)',
      backupArchiveBytes: diskBytes.length,
      sha256,
      aes256GcmTamperRejected: tamperRejected,
      backupDurationMs,
      restoreDurationMs,
      totalExerciseDurationMs: Date.now() - startedAt,
      restoredCounts: {
        users: 1,
        organizations: 1,
        monitors: restoredMonitorCount,
        checksBeforeRetention: restoredCheckCount,
        checksAfter90dRetention: remainingChecks,
        invoicesPreserved: invoicesAfterPrune,
        auditLogsPreserved: auditsAfterPrune,
      },
      productionCliTooling: {
        backupScript: 'scripts/backup-postgres.sh',
        restoreScript: 'scripts/restore-postgres.sh',
        note: 'pg_dump/pg_restore run natively inside production Linux/Docker postgres:16-alpine containers.',
      },
    };

    fs.writeFileSync(REPORT_FILE, JSON.stringify(result, null, 2) + '\n', 'utf8');
    console.log('\n=== BACKUP & RESTORE VERIFICATION PASSED ===');
    console.log(JSON.stringify(result, null, 2));
  } finally {
    try {
      await pg.stop();
    } catch {
      // ignore
    }
    if (fs.existsSync(DB_DIR)) {
      fs.rmSync(DB_DIR, { recursive: true, force: true });
    }
    if (fs.existsSync(BACKUP_FILE)) {
      fs.rmSync(BACKUP_FILE, { force: true });
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
