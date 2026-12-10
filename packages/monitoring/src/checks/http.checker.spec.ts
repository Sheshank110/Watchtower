import * as http from 'node:http';
import * as net from 'node:net';
import { CheckOutcome, MonitorType } from '@watchtower/shared';
import { runHttpCheck } from './http.checker';

describe('HTTP / Website / API Checker', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.statusCode = 200;
        res.end('OK');
        return;
      }
      if (req.url === '/created') {
        res.statusCode = 201;
        res.end('Created');
        return;
      }
      if (req.url === '/fail') {
        res.statusCode = 503;
        res.end('Unavailable');
        return;
      }
      if (req.url === '/slow') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.statusCode = 200;
            res.end('Slow OK');
          }
        }, 800);
        return;
      }
      if (req.url === '/redirect-ok') {
        res.statusCode = 302;
        res.setHeader('Location', '/ok');
        res.end();
        return;
      }
      if (req.url === '/redirect-ssrf') {
        res.statusCode = 302;
        res.setHeader('Location', 'http://169.254.169.254/latest/meta-data');
        res.end();
        return;
      }
      if (req.url === '/large') {
        res.statusCode = 200;
        res.end('x'.repeat(8192));
        return;
      }
      res.statusCode = 404;
      res.end('Not found');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as net.AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('succeeds on expected HTTP 200 status and custom expected codes', async () => {
    const resOk = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `${baseUrl}/ok`,
      timeoutMs: 3000,
      expectedStatusCodes: [200],
      allowPrivateNetworkTargets: true,
    });
    expect(resOk.outcome).toBe(CheckOutcome.SUCCESS);
    expect(resOk.isUp).toBe(true);
    expect(resOk.statusCode).toBe(200);

    const resCreated = await runHttpCheck({
      type: MonitorType.API,
      target: `${baseUrl}/created`,
      timeoutMs: 3000,
      expectedStatusCodes: [200, 201],
      allowPrivateNetworkTargets: true,
    });
    expect(resCreated.outcome).toBe(CheckOutcome.SUCCESS);
    expect(resCreated.statusCode).toBe(201);
  });

  it('reports FAILURE on unexpected status code and connection refusal', async () => {
    const resFail = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `${baseUrl}/fail`,
      timeoutMs: 3000,
      expectedStatusCodes: [200],
      allowPrivateNetworkTargets: true,
    });
    expect(resFail.outcome).toBe(CheckOutcome.FAILURE);
    expect(resFail.isUp).toBe(false);
    expect(resFail.statusCode).toBe(503);
    expect(resFail.errorCode).toBe('UNEXPECTED_STATUS_CODE');

    // Allocate and immediately close an ephemeral TCP port for connection refused test
    const deadServer = net.createServer();
    await new Promise<void>((r) => deadServer.listen(0, '127.0.0.1', () => r()));
    const deadPort = (deadServer.address() as net.AddressInfo).port;
    await new Promise<void>((r) => deadServer.close(() => r()));

    const resRefused = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `http://127.0.0.1:${deadPort}/health`,
      timeoutMs: 3000,
      allowPrivateNetworkTargets: true,
    });
    expect(resRefused.outcome).toBe(CheckOutcome.FAILURE);
    expect(resRefused.isUp).toBe(false);
  });

  it('detects timeouts cleanly as CheckOutcome.TIMEOUT', async () => {
    const resTimeout = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `${baseUrl}/slow`,
      timeoutMs: 150,
      allowPrivateNetworkTargets: true,
    });
    expect(resTimeout.outcome).toBe(CheckOutcome.TIMEOUT);
    expect(resTimeout.isUp).toBe(false);
    expect(resTimeout.errorCode).toBe('TIMEOUT');
  });

  it('handles disabled vs enabled redirects safely', async () => {
    const noRedirect = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `${baseUrl}/redirect-ok`,
      timeoutMs: 3000,
      expectedStatusCodes: [200],
      followRedirects: false,
      allowPrivateNetworkTargets: true,
    });
    expect(noRedirect.outcome).toBe(CheckOutcome.FAILURE);
    expect(noRedirect.statusCode).toBe(302);

    const withRedirect = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `${baseUrl}/redirect-ok`,
      timeoutMs: 3000,
      expectedStatusCodes: [200],
      followRedirects: true,
      allowPrivateNetworkTargets: true,
    });
    expect(withRedirect.outcome).toBe(CheckOutcome.SUCCESS);
    expect(withRedirect.statusCode).toBe(200);
    expect(withRedirect.metadata?.redirectCount).toBe(1);
  });

  it('truncates oversized HTTP responses cleanly without memory exhaustion', async () => {
    const res = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `${baseUrl}/large`,
      timeoutMs: 3000,
      maxHttpResponseBytes: 512,
      allowPrivateNetworkTargets: true,
    });
    expect(res.outcome).toBe(CheckOutcome.SUCCESS);
    expect(res.metadata?.responseTruncated).toBe(true);
    expect(res.metadata?.bytesRead).toBe(512);
  });

  it('blocks SSRF targets by default (127.0.0.1)', async () => {
    const blocked = await runHttpCheck({
      type: MonitorType.HTTP,
      target: `${baseUrl}/ok`,
      timeoutMs: 3000,
      allowPrivateNetworkTargets: false,
    });
    expect(blocked.outcome).toBe(CheckOutcome.ERROR);
    expect(blocked.errorCode).toBe('TARGET_VALIDATION_FAILED');
  });
});
