const http = require('http');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const repoRoot = path.resolve(__dirname, '..');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fetchStatus(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        res.resume();
        resolve(res.statusCode);
      })
      .on('error', reject);
  });
}

async function waitForHttp(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const status = await fetchStatus(url);
      if (status >= 200 && status < 400) return;
    } catch {
      // retry
    }
    await wait(500);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function startSmtpTestSink(smtpPort = 1025, httpPort = 8025) {
  const messages = [];

  const smtpServer = net.createServer((socket) => {
    let inData = false;
    let buffer = '';
    let currentTo = '';
    let dataBuffer = '';

    socket.write('220 localhost Watchtower-Test-SMTP\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (inData) {
        dataBuffer += buffer;
        buffer = '';
        const endIdx = dataBuffer.indexOf('\r\n.\r\n');
        if (endIdx !== -1) {
          const fullBody = dataBuffer.slice(0, endIdx);
          messages.push({ to: currentTo, body: fullBody });
          inData = false;
          dataBuffer = '';
          socket.write('250 2.0.0 OK queued\r\n');
        }
        return;
      }

      const lines = buffer.split('\r\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM')) {
          socket.write('250 OK\r\n');
        } else if (upper.startsWith('RCPT TO')) {
          currentTo = line.slice(line.indexOf(':') + 1).trim();
          socket.write('250 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          dataBuffer = buffer;
          buffer = '';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          break;
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  const httpServer = http.createServer((req, res) => {
    if (req.url === '/messages') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(messages));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  return new Promise((resolve) => {
    smtpServer.listen(smtpPort, '127.0.0.1', () => {
      httpServer.listen(httpPort, '127.0.0.1', () => {
        resolve({
          close: () => {
            smtpServer.close();
            httpServer.close();
          },
        });
      });
    });
  });
}

async function main() {
  console.log('1. Starting local SMTP test sink on :1025 and HTTP inspection API on :8025...');
  const smtpSink = await startSmtpTestSink(1025, 8025);

  const dbDir = path.join(repoRoot, '.local-data', 'playwright-e2e-pg');
  const pgDaemon = spawn(
    'node',
    [path.join(repoRoot, 'scripts', 'e2e-pg-daemon.js'), '5435', dbDir, 'watchtower_pw'],
    { cwd: repoRoot, stdio: ['pipe', 'pipe', 'pipe'] },
  );

  let apiProc = null;
  let webProc = null;

  try {
    console.log('2. Starting PostgreSQL and applying Prisma migrations...');
    const dbUrl = await new Promise((resolve, reject) => {
      let errOut = '';
      pgDaemon.stdout.on('data', (d) => {
        const match = d.toString().match(/PG_READY:(postgresql:\/\/[^\r\n]+)/);
        if (match && match[1]) resolve(match[1].trim());
      });
      pgDaemon.stderr.on('data', (d) => {
        errOut += d.toString();
      });
      pgDaemon.on('exit', (code) => {
        if (code !== 0) reject(new Error(`PG daemon exited (${code}): ${errOut}`));
      });
    });

    console.log('3. Starting NestJS API on :4000...');
    apiProc = spawn('node', ['apps/api/dist/main.js'], {
      cwd: repoRoot,
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_ENV: 'development',
        APP_URL: 'http://localhost:3000',
        PORT: '4000',
        CORS_ORIGINS: 'http://localhost:3000,http://127.0.0.1:3000',
        DATABASE_URL: dbUrl,
        REDIS_URL: 'redis://localhost:6379/0',
        JWT_SECRET: 'watchtower-playwright-jwt-secret-key-at-least-32-chars',
        ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        EMAIL_PROVIDER: 'smtp',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1025',
        SMTP_SECURE: 'false',
        COOKIE_SECURE: 'false',
        AUTH_RATE_LIMIT_MAX: '100',
        RATE_LIMIT_MAX: '500',
      },
    });
    await waitForHttp('http://127.0.0.1:4000/api/v1/health/liveness');

    console.log('4. Starting Next.js Web on :3000...');
    webProc = spawn('pnpm', ['--filter', '@watchtower/web', 'start'], {
      cwd: repoRoot,
      stdio: 'inherit',
      shell: true,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: 'http://localhost:4000/api/v1',
      },
    });
    await waitForHttp('http://127.0.0.1:3000');

    console.log('5. Running Playwright E2E test suite...');
    const pwExitCode = await new Promise((resolve) => {
      const pw = spawn('pnpm', ['--filter', '@watchtower/web', 'test:e2e'], {
        cwd: repoRoot,
        stdio: 'inherit',
        shell: true,
        env: {
          ...process.env,
          TEST_SMTP_API_URL: 'http://127.0.0.1:8025',
        },
      });
      pw.on('exit', (code) => resolve(code ?? 1));
    });

    if (pwExitCode !== 0) {
      throw new Error(`Playwright tests failed with exit code ${pwExitCode}`);
    }
    console.log('Playwright E2E tests passed!');
  } finally {
    if (webProc) {
      try {
        if (process.platform === 'win32') {
          spawn('taskkill', ['/pid', String(webProc.pid), '/T', '/F']);
        } else {
          webProc.kill('SIGTERM');
        }
      } catch {}
    }
    if (apiProc) {
      try {
        apiProc.kill('SIGTERM');
      } catch {}
    }
    await new Promise((resolve) => {
      pgDaemon.once('exit', () => resolve());
      pgDaemon.stdin.write('STOP\n');
      setTimeout(() => {
        try {
          pgDaemon.kill('SIGTERM');
        } catch {}
        resolve();
      }, 5000);
    });
    smtpSink.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
