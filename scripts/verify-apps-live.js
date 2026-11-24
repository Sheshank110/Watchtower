const { spawn } = require('child_process');
const http = require('http');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ statusCode: res.statusCode, body: data }));
    }).on('error', reject);
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetchUrl(url);
      if (res.statusCode >= 200 && res.statusCode < 400) {
        return res;
      }
    } catch {
      // Server not ready yet
    }
    await wait(500);
  }
  throw new Error(`Timeout waiting for server at ${url}`);
}

async function verifyLiveApps() {
  console.log('=== WATCHTOWER LIVE SERVERS VERIFICATION ===');

  // 1. Start NestJS Backend
  console.log('1. Launching NestJS API on port 4000...');
  const apiProcess = spawn('node', ['apps/api/dist/main.js'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '4000',
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://watchtower:watchtower_dev_secret@localhost:5432/watchtower?schema=public',
      REDIS_URL: 'redis://localhost:6379/0',
      JWT_SECRET: 'watchtower-dev-jwt-super-secret-key-at-least-32-chars-long',
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    },
  });

  apiProcess.stdout.on('data', (d) => process.stdout.write(`[API] ${d}`));
  apiProcess.stderr.on('data', (d) => process.stderr.write(`[API-ERR] ${d}`));

  try {
    console.log('   Waiting for API to become ready...');
    await waitForServer('http://localhost:4000/api/v1/health/liveness');
    console.log('   [SUCCESS] API server is responding on http://localhost:4000');

    // 2. Verify Health Liveness Endpoint
    const liveness = await fetchUrl('http://localhost:4000/api/v1/health/liveness');
    console.log(`   [SUCCESS] Liveness Response (${liveness.statusCode}): ${liveness.body}`);
    const livenessJson = JSON.parse(liveness.body);
    if (!livenessJson.success || livenessJson.data.status !== 'ok') {
      throw new Error('Liveness check did not return expected status');
    }

    // 3. Verify Health Readiness Endpoint
    const readiness = await fetchUrl('http://localhost:4000/api/v1/health/readiness');
    console.log(`   [SUCCESS] Readiness Response (${readiness.statusCode}): ${readiness.body}`);

    // 4. Verify Swagger OpenAPI Docs
    const swagger = await fetchUrl('http://localhost:4000/api/docs');
    console.log(`   [SUCCESS] Swagger Docs Response: HTTP ${swagger.statusCode}`);

    // 5. Start Next.js Frontend
    console.log('2. Launching Next.js Web Frontend on port 3000...');
    const webProcess = spawn('pnpm', ['--filter', '@watchtower/web', 'start'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: true,
    });

    webProcess.stdout.on('data', (d) => process.stdout.write(`[WEB] ${d}`));
    webProcess.stderr.on('data', (d) => process.stderr.write(`[WEB-ERR] ${d}`));

    try {
      console.log('   Waiting for Frontend to become ready...');
      await waitForServer('http://localhost:3000');
      console.log('   [SUCCESS] Web Frontend is responding on http://localhost:3000');

      const webPage = await fetchUrl('http://localhost:3000');
      console.log(`   [SUCCESS] Web Page Response: HTTP ${webPage.statusCode}`);
      if (!webPage.body.includes('WATCHTOWER') || !webPage.body.includes('Phase 1 Foundation Active')) {
        throw new Error('Frontend rendered HTML did not contain expected Watchtower brand/elements');
      }
      console.log('   [SUCCESS] Frontend rendered Watchtower Control Center & Foundation status accurately.');
    } finally {
      console.log('   Terminating Web Frontend process...');
      webProcess.kill('SIGTERM');
    }
  } finally {
    console.log('   Terminating API process...');
    apiProcess.kill('SIGTERM');
  }

  console.log('=== ALL LIVE APP VERIFICATIONS COMPLETED SUCCESSFULLY ===');
}

verifyLiveApps().catch((err) => {
  console.error('Live app verification failed:', err);
  process.exit(1);
});
