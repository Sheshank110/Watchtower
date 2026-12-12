#!/usr/bin/env node
/**
 * Watchtower Phase 7 Local Performance & Load Benchmark Runner
 * Spawns an isolated Embedded PostgreSQL + compiled NestJS API and measures real throughput,
 * latency percentiles (p50/p95/p99), error rates, and large-dataset query latency.
 */
const { spawn } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const REPO_ROOT = path.resolve(__dirname, '..');
const API_PORT = 4098;
const PG_PORT = 5441;
const DB_DIR = path.join(REPO_ROOT, '.local-data', 'bench-pg2');

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx] * 100) / 100;
}

function httpRequest(agent, options, bodyStr = null, timeoutMs = 15000) {
  const start = performance.now();
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: API_PORT,
        agent,
        timeout: timeoutMs,
        ...options,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const latencyMs = performance.now() - start;
          let json = null;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            // ignore non-json
          }
          resolve({ statusCode: res.statusCode || 0, latencyMs, json });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('HTTP_TIMEOUT'));
    });
    req.on('error', () => {
      resolve({ statusCode: 0, latencyMs: performance.now() - start, json: null });
    });
    if (bodyStr) {
      req.write(bodyStr);
    }
    req.end();
  });
}

async function runBurst(label, concurrency, totalRequests, makeRequestFn) {
  const latencies = [];
  const statusCounts = {};
  let succeeded = 0;
  let failed = 0;
  let launched = 0;

  const wallStart = performance.now();
  async function worker() {
    while (launched < totalRequests) {
      launched += 1;
      const res = await makeRequestFn();
      latencies.push(res.latencyMs);
      statusCounts[res.statusCode] = (statusCounts[res.statusCode] || 0) + 1;
      if (res.statusCode >= 200 && res.statusCode < 400) {
        succeeded += 1;
      } else {
        failed += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, totalRequests) }, () => worker()));
  const totalWallMs = performance.now() - wallStart;
  latencies.sort((a, b) => a - b);

  return {
    scenario: label,
    concurrency,
    totalRequests,
    succeeded,
    failed,
    statusCounts,
    errorRatePct: Math.round((failed / totalRequests) * 10000) / 100,
    totalWallMs: Math.round(totalWallMs),
    reqPerSec: Math.round((totalRequests / (totalWallMs / 1000)) * 100) / 100,
    minMs: Math.round((latencies[0] || 0) * 100) / 100,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: Math.round((latencies[latencies.length - 1] || 0) * 100) / 100,
  };
}

async function waitForServer(agent, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await httpRequest(agent, { path: '/api/v1/health/liveness', method: 'GET' });
    if (res.statusCode === 200) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Timed out waiting for benchmark API server');
}

async function main() {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });
  let pgDaemon = null;
  let apiProc = null;

  try {
    console.log('1. Starting isolated PostgreSQL instance for benchmark...');
    const dbUrl = await new Promise((resolve, reject) => {
      const child = spawn(
        'node',
        [path.join(REPO_ROOT, 'scripts', 'e2e-pg-daemon.js'), String(PG_PORT), DB_DIR, 'watchtower_bench'],
        { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'pipe'] },
      );
      pgDaemon = child;
      let errText = '';
      child.stdout.on('data', (d) => {
        const m = d.toString().match(/PG_READY:(postgresql:\/\/[^\r\n]+)/);
        if (m) resolve(m[1].trim());
      });
      child.stderr.on('data', (d) => (errText += d.toString()));
      child.on('exit', (code) => {
        if (code !== 0) reject(new Error(`PG daemon exited (${code}): ${errText}`));
      });
    });

    console.log('2. Launching compiled Watchtower API...');
    apiProc = spawn('node', ['apps/api/dist/main.js'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(API_PORT),
        API_HOST: '127.0.0.1',
        APP_URL: 'http://127.0.0.1:3000',
        DATABASE_URL: dbUrl,
        REDIS_URL: 'redis://127.0.0.1:6399/0',
        JWT_SECRET: 'watchtower-bench-jwt-secret-key-at-least-32-chars-long',
        ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        COOKIE_SECURE: 'false',
        EMAIL_PROVIDER: 'console',
        RATE_LIMIT_MAX: '50000',
        AUTH_RATE_LIMIT_MAX: '50000',
        ALLOW_PRIVATE_NETWORK_TARGETS: 'true',
      },
    });

    const apiLogs = [];
    apiProc.stdout.on('data', (d) => apiLogs.push(`[API] ${d.toString().trim()}`));
    apiProc.stderr.on('data', (d) => apiLogs.push(`[API-ERR] ${d.toString().trim()}`));
    apiProc.on('exit', (code, sig) => {
      console.error(`!!! API PROCESS EXITED EARLY code=${code} sig=${sig}`);
      console.error(apiLogs.slice(-25).join('\n'));
    });

    await waitForServer(agent);

    console.log('3. Seeding benchmark tenant, monitors, agent, and 2,500 historical checks...');
    const { PrismaClient } = require(path.join(REPO_ROOT, 'packages', 'database'));
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

    const regEmail = `bench-${crypto.randomBytes(4).toString('hex')}@watchtower.local`;
    const regBody = JSON.stringify({
      email: regEmail,
      fullName: 'Benchmark Admin',
      password: 'BenchPassword#2026!',
      organizationName: 'Benchmark Org',
    });
    const regRes = await httpRequest(
      agent,
      {
        path: '/api/v1/auth/register',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(regBody) },
      },
      regBody,
    );
    if (regRes.statusCode !== 201) {
      throw new Error(`Register failed: ${regRes.statusCode}`);
    }

    await prisma.user.update({ where: { email: regEmail }, data: { isEmailVerified: true } });

    const loginBody = JSON.stringify({ email: regEmail, password: 'BenchPassword#2026!' });
    const loginRes = await httpRequest(
      agent,
      {
        path: '/api/v1/auth/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(loginBody) },
      },
      loginBody,
    );
    const token = loginRes.json.data.accessToken;
    const orgId = loginRes.json.data.organizations[0].id;
    const userId = loginRes.json.data.user.id;

    // Seed 5 monitors + 2,500 check results
    const monitorIds = [];
    for (let i = 0; i < 5; i += 1) {
      const m = await prisma.monitor.create({
        data: {
          organizationId: orgId,
          createdByUserId: userId,
          name: `Bench Monitor ${i + 1}`,
          type: 'HTTPS',
          target: `https://example-${i}.test`,
          intervalSeconds: 60,
          timeoutSeconds: 5,
          failureThreshold: 3,
          recoveryThreshold: 2,
          authorizedTargetConfirmed: true,
          status: 'UP',
          isPaused: false,
        },
      });
      monitorIds.push(m.id);
    }

    const now = Date.now();
    const checkRows = [];
    for (let i = 0; i < 2500; i += 1) {
      const mid = monitorIds[i % monitorIds.length];
      checkRows.push({
        organizationId: orgId,
        monitorId: mid,
        outcome: i % 50 === 0 ? 'FAILURE' : 'SUCCESS',
        isUp: i % 50 !== 0,
        statusCode: i % 50 === 0 ? 503 : 200,
        responseTimeMs: 40 + (i % 120),
        checkedAt: new Date(now - i * 30_000),
      });
    }
    await prisma.monitorCheckResult.createMany({ data: checkRows });

    // Enroll one agent cleanly for ingestion throughput benchmark
    const tokBody = JSON.stringify({ name: 'BenchAgent', expiresInMinutes: 60, maxUses: 1 });
    const tokRes = await httpRequest(
      agent,
      {
        path: `/api/v1/organizations/${orgId}/agents/enrollment-tokens`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Content-Length': Buffer.byteLength(tokBody),
        },
      },
      tokBody,
    );
    const enrollBody = JSON.stringify({
      enrollmentToken: tokRes.json.data.rawToken,
      hostname: 'bench-host-01',
      platform: 'linux',
      osDistro: 'Ubuntu',
      osRelease: '24.04',
      architecture: 'x64',
      cpuModel: 'AMD EPYC',
      cpuCores: 8,
      totalMemoryBytes: '17179869184',
      diskSummary: [{ mount: '/', sizeBytes: '107374182400' }],
      agentVersion: '0.4.0',
    });
    const enrollRes = await httpRequest(
      agent,
      {
        path: '/api/v1/agents/enroll',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(enrollBody) },
      },
      enrollBody,
    );
    const { agentId, agentCredential } = enrollRes.json.data;

    console.log('4. Executing controlled concurrency benchmarks (100 / 500 / 1,000)...');
    const scenarios = [];

    const runAndLog = async (label, concurrency, total, fn) => {
      console.log(`   -> Running: ${label}...`);
      const res = await runBurst(label, concurrency, total, fn);
      console.log(`      Done: ${res.reqPerSec} req/s | p50=${res.p50Ms}ms p95=${res.p95Ms}ms errors=${res.failed}/${res.totalRequests} statuses=${JSON.stringify(res.statusCounts)}`);
      scenarios.push(res);
    };

    await runAndLog('Liveness Probe (100 concurrent, 500 reqs)', 100, 500, () =>
      httpRequest(agent, { path: '/api/v1/health/liveness', method: 'GET' }),
    );

    await runAndLog('Liveness Probe Burst (500 concurrent, 1,000 reqs)', 500, 1000, () =>
      httpRequest(agent, { path: '/api/v1/health/liveness', method: 'GET' }),
    );

    await runAndLog('Dashboard Overview Read (100 concurrent, 300 reqs)', 100, 300, () =>
      httpRequest(agent, {
        path: `/api/v1/dashboard/overview?organizationId=${orgId}`,
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }),
    );

    await runAndLog('Analytics Over 2,500 Checks (50 concurrent, 200 reqs)', 50, 200, () =>
      httpRequest(agent, {
        path: `/api/v1/organizations/${orgId}/analytics?range=24h`,
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }),
    );

    await runAndLog('Agent Heartbeat Ingestion (100 concurrent, 300 reqs)', 100, 300, () => {
      const hb = JSON.stringify({
        agentId,
        hostname: 'bench-host-01',
        platform: 'linux',
        osDistro: 'Ubuntu',
        osRelease: '24.04',
        agentVersion: '0.4.0',
        status: 'ONLINE',
        timestamp: new Date().toISOString(),
        uptimeSeconds: 3600,
        queueDepth: 0,
      });
      return httpRequest(
        agent,
        {
          path: '/api/v1/agents/heartbeat',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(hb),
            'X-Agent-Id': agentId,
            'X-Agent-Secret': agentCredential,
          },
        },
        hb,
      );
    });

    await runAndLog('Paginated Check History (100 concurrent, 500 reqs)', 100, 500, () =>
      httpRequest(agent, {
        path: `/api/v1/organizations/${orgId}/monitors/${monitorIds[0]}/checks?page=1&limit=25`,
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }),
    );

    await prisma.$disconnect();

    const report = {
      executedAt: new Date().toISOString(),
      environment: {
        platform: `${os.platform()} ${os.release()} (${os.arch()})`,
        cpus: os.cpus().length,
        cpuModel: os.cpus()[0]?.model || 'unknown',
        totalMemGb: Math.round((os.totalmem() / 1024 ** 3) * 100) / 100,
        nodeVersion: process.version,
        database: 'Embedded PostgreSQL 18.7 (single localhost node)',
        note: 'Controlled local single-node measurements only; not multi-node cloud SLA guarantees.',
      },
      seededDataset: {
        organizations: 1,
        monitors: 5,
        monitorCheckResults: 2500,
        enrolledAgents: 1,
      },
      scenarios,
    };

    const outPath = path.join(REPO_ROOT, 'docs', 'BENCHMARK_RESULTS.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log('\n=== BENCHMARK COMPLETE ===');
    console.table(
      scenarios.map((s) => ({
        Scenario: s.scenario,
        RPS: s.reqPerSec,
        p50_ms: s.p50Ms,
        p95_ms: s.p95Ms,
        p99_ms: s.p99Ms,
        Errors: `${s.failed}/${s.totalRequests}`,
      })),
    );
    console.log(`Saved full metrics -> ${outPath}`);
  } finally {
    agent.destroy();
    if (apiProc) apiProc.kill('SIGTERM');
    if (pgDaemon) {
      await new Promise((resolve) => {
        pgDaemon.once('exit', resolve);
        pgDaemon.stdin.write('STOP\n');
        setTimeout(() => {
          pgDaemon.kill('SIGTERM');
          resolve();
        }, 4000);
      });
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
