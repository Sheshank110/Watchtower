#!/usr/bin/env node
/**
 * Watchtower Local Staging Smoke Validation
 * Boots isolated Embedded PostgreSQL + compiled API + compiled Worker + built Next.js Web
 * and verifies end-to-end service availability, security headers, metrics, and external self-monitoring.
 */
const { spawn, execSync } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const PG_PORT = 5443;
const API_PORT = 4097;
const WORKER_PORT = 4096;
const WEB_PORT = 3097;
const DB_DIR = path.join(REPO_ROOT, '.local-data', 'staging-smoke-pg');
const REPORT_PATH = path.join(REPO_ROOT, 'docs', 'STAGING_SMOKE_REPORT.json');

function fetchUrl(url, headers = {}) {
  return new Promise((resolve) => {
    const req = http.get(url, { headers, timeout: 8000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', (err) => resolve({ statusCode: 0, headers: {}, body: '', error: err.message }));
  });
}

async function waitForOk(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetchUrl(url);
    if (res.statusCode >= 200 && res.statusCode < 400) return res;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  let pgDaemon = null;
  let apiProc = null;
  let workerProc = null;
  let webProc = null;
  const metricsToken = 'wt_stage_metrics_tok_local_2026';

  try {
    console.log('1. Starting staging-smoke PostgreSQL...');
    const dbUrl = await new Promise((resolve, reject) => {
      const child = spawn(
        'node',
        [path.join(REPO_ROOT, 'scripts', 'e2e-pg-daemon.js'), String(PG_PORT), DB_DIR, 'watchtower_staging_smoke'],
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

    console.log('2. Launching API, Worker, and Next.js Web servers...');
    const sharedEnv = {
      ...process.env,
      NODE_ENV: 'test',
      APP_URL: `http://127.0.0.1:${WEB_PORT}`,
      CORS_ORIGINS: `http://127.0.0.1:${WEB_PORT}`,
      DATABASE_URL: dbUrl,
      REDIS_URL: 'redis://127.0.0.1:6399/0',
      JWT_SECRET: 'watchtower-staging-smoke-jwt-secret-at-least-32-chars',
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      COOKIE_SECURE: 'false',
      EMAIL_PROVIDER: 'console',
      METRICS_AUTH_TOKEN: metricsToken,
    };

    apiProc = spawn('node', ['apps/api/dist/main.js'], {
      cwd: REPO_ROOT,
      stdio: 'pipe',
      env: { ...sharedEnv, PORT: String(API_PORT), API_HOST: '127.0.0.1' },
    });

    workerProc = spawn('node', ['apps/worker/dist/main.js'], {
      cwd: REPO_ROOT,
      stdio: 'pipe',
      env: { ...sharedEnv, WORKER_HEALTH_HOST: '127.0.0.1', WORKER_HEALTH_PORT: String(WORKER_PORT) },
    });

    const nextBin = path.join(REPO_ROOT, 'apps', 'web', 'node_modules', 'next', 'dist', 'bin', 'next');
    webProc = spawn('node', [nextBin, 'start', '-p', String(WEB_PORT), '-H', '127.0.0.1'], {
      cwd: path.join(REPO_ROOT, 'apps', 'web'),
      stdio: 'pipe',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_PUBLIC_API_URL: `http://127.0.0.1:${API_PORT}/api/v1`,
        NEXT_PUBLIC_WS_URL: `ws://127.0.0.1:${API_PORT}/ws/telemetry`,
      },
    });

    await Promise.all([
      waitForOk(`http://127.0.0.1:${API_PORT}/api/v1/health/liveness`),
      waitForOk(`http://127.0.0.1:${WORKER_PORT}/health/live`),
      waitForOk(`http://127.0.0.1:${WEB_PORT}/login`),
    ]);

    console.log('3. Executing external self-monitoring probe & verifying security headers/metrics...');
    const selfMonOut = execSync('node scripts/self-monitor-check.js', {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        WATCHTOWER_WEB_URL: `http://127.0.0.1:${WEB_PORT}/login`,
        WATCHTOWER_API_URL: `http://127.0.0.1:${API_PORT}`,
        WATCHTOWER_WORKER_HEALTH_URL: `http://127.0.0.1:${WORKER_PORT}/health/live`,
        METRICS_AUTH_TOKEN: metricsToken,
      },
    });
    console.log(selfMonOut.trim());

    const webRes = await fetchUrl(`http://127.0.0.1:${WEB_PORT}/login`);
    const apiHealth = await fetchUrl(`http://127.0.0.1:${API_PORT}/api/v1/health/readiness`);
    const unauthMetrics = await fetchUrl(`http://127.0.0.1:${API_PORT}/api/v1/metrics`);
    const authProm = await fetchUrl(`http://127.0.0.1:${API_PORT}/api/v1/metrics/prometheus`, {
      'X-Metrics-Token': metricsToken,
    });
    const workerHealth = await fetchUrl(`http://127.0.0.1:${WORKER_PORT}/health/live`);

    if (webRes.statusCode !== 200) throw new Error(`Web status ${webRes.statusCode}`);
    if (!webRes.headers['x-frame-options'] || !webRes.headers['content-security-policy']) {
      throw new Error('Missing Next.js security headers');
    }
    if (!apiHealth.headers['x-request-id'] || !apiHealth.headers['x-content-type-options']) {
      throw new Error('Missing API security/correlation headers');
    }
    if (unauthMetrics.statusCode !== 401) {
      throw new Error(`Expected 401 on unauthenticated /metrics when METRICS_AUTH_TOKEN is set, got ${unauthMetrics.statusCode}`);
    }
    if (authProm.statusCode !== 200 || !authProm.body.includes('watchtower_api_uptime_seconds')) {
      throw new Error('Prometheus metrics scrape verification failed');
    }

    const summary = {
      executedAt: new Date().toISOString(),
      mode: 'Local simulated staging (Embedded PostgreSQL 18.7 + compiled API + compiled Worker + built Next.js server; Redis offline fallback)',
      checks: {
        webStatus: webRes.statusCode,
        webHasCspHeader: Boolean(webRes.headers['content-security-policy']),
        webHasXFrameOptions: webRes.headers['x-frame-options'],
        apiReadinessStatus: apiHealth.statusCode,
        apiHasRequestId: Boolean(apiHealth.headers['x-request-id']),
        apiHasNoSniff: apiHealth.headers['x-content-type-options'],
        workerHealthStatus: workerHealth.statusCode,
        metricsTokenEnforced401: unauthMetrics.statusCode === 401,
        prometheusScrapeOk: authProm.statusCode === 200,
        selfMonitorOutput: selfMonOut.trim().split('\n'),
      },
    };

    fs.writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log('\n=== LOCAL STAGING SMOKE VALIDATION PASSED ===');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    if (webProc) webProc.kill('SIGTERM');
    if (workerProc) workerProc.kill('SIGTERM');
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
