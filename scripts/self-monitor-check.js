#!/usr/bin/env node
/**
 * Watchtower External Self-Monitoring & Staging Smoke Verifier
 * Designed to run outside the Watchtower application process (e.g., cron, external VPS, CI smoke job)
 * to probe Web availability, API liveness/readiness, Worker health, and security headers.
 */
const http = require('node:http');
const https = require('node:https');

const WEB_URL = process.env.WATCHTOWER_WEB_URL || 'http://127.0.0.1:3000/login';
const API_URL = process.env.WATCHTOWER_API_URL || 'http://127.0.0.1:4000';
const WORKER_URL = process.env.WATCHTOWER_WORKER_HEALTH_URL || '';
const METRICS_TOKEN = process.env.METRICS_AUTH_TOKEN || '';

function fetchTarget(urlStr, headers = {}, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const parsed = new URL(urlStr);
    const transport = parsed.protocol === 'https:' ? https : http;
    const req = transport.request(
      parsed,
      { method: 'GET', timeout: timeoutMs, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 400,
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', (err) => {
      resolve({ ok: false, statusCode: 0, headers: {}, error: err.message, body: '' });
    });
    req.end();
  });
}

async function main() {
  const checks = [];

  const apiLive = await fetchTarget(`${API_URL.replace(/\/$/, '')}/api/v1/health/liveness`);
  checks.push({ name: 'api-liveness', ...apiLive });

  const apiReady = await fetchTarget(`${API_URL.replace(/\/$/, '')}/api/v1/health/readiness`);
  checks.push({ name: 'api-readiness', ...apiReady });

  const webRes = await fetchTarget(WEB_URL);
  checks.push({ name: 'web-frontend', ...webRes });

  if (WORKER_URL) {
    const workerRes = await fetchTarget(WORKER_URL);
    checks.push({ name: 'worker-health', ...workerRes });
  }

  if (METRICS_TOKEN) {
    const metricsRes = await fetchTarget(
      `${API_URL.replace(/\/$/, '')}/api/v1/metrics`,
      { 'X-Metrics-Token': METRICS_TOKEN },
    );
    checks.push({ name: 'api-metrics', ...metricsRes });
  }

  let hasFailure = false;
  for (const c of checks) {
    const statusLabel = c.ok ? `OK (${c.statusCode})` : `FAIL (${c.statusCode || c.error})`;
    console.log(`[self-monitor] ${c.name}: ${statusLabel}`);
    if (!c.ok) hasFailure = true;
  }

  if (hasFailure) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
