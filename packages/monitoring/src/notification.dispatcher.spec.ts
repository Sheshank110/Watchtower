import * as http from 'node:http';
import {
  sendSignedWebhookNotification,
  sendTelegramNotification,
  signWebhookPayload,
  validateWebhookDestination,
  verifyWebhookSignature,
} from './notification.dispatcher';

describe('Notification Dispatcher (Webhooks, HMAC Signatures & Telegram)', () => {
  it('signs and verifies timestamped webhook payloads and rejects tampered or stale signatures', () => {
    const body = JSON.stringify({ eventType: 'MONITOR_DOWN', monitorId: 'm-1' });
    const secret = 'wt_whsec_test_secret_123456';
    const sigHeader = signWebhookPayload(body, secret);

    expect(verifyWebhookSignature(body, sigHeader, secret)).toBe(true);
    expect(verifyWebhookSignature(body + ' ', sigHeader, secret)).toBe(false);
    expect(verifyWebhookSignature(body, sigHeader, 'wrong-secret')).toBe(false);

    const staleHeader = signWebhookPayload(body, secret, Math.floor(Date.now() / 1000) - 600);
    expect(verifyWebhookSignature(body, staleHeader, secret, 300)).toBe(false);
  });

  it('blocks private IP and plain HTTP webhook URLs by default via SSRF protection', async () => {
    await expect(
      validateWebhookDestination('https://127.0.0.1/hook', false),
    ).rejects.toThrow(/SSRF/i);

    await expect(
      validateWebhookDestination('http://example.com/hook', false),
    ).rejects.toThrow(/HTTPS/i);
  });

  it('delivers signed webhook payloads to a local HTTP endpoint with verifiable X-Watchtower-Signature', async () => {
    let receivedSignature = '';
    let receivedRawBody = '';
    let receivedEventHeader = '';

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        receivedRawBody = Buffer.concat(chunks).toString('utf8');
        receivedSignature = String(req.headers['x-watchtower-signature'] ?? '');
        receivedEventHeader = String(req.headers['x-watchtower-event'] ?? '');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ received: true }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const secret = 'wt_whsec_live_fixture_key';

    try {
      const outcome = await sendSignedWebhookNotification({
        url: `http://127.0.0.1:${port}/webhook`,
        secret,
        eventType: 'MONITOR_DOWN',
        payload: { monitorName: 'checkout-api', latencyMs: 5000 },
        allowPrivateNetworkTargets: true,
      });

      expect(outcome.ok).toBe(true);
      expect(outcome.httpStatus).toBe(200);
      expect(receivedEventHeader).toBe('MONITOR_DOWN');
      expect(verifyWebhookSignature(receivedRawBody, receivedSignature, secret)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('dispatches Telegram notifications to Bot API HTTP endpoint fixture and supports controlled fixture mode', async () => {
    const fixtureRes = await sendTelegramNotification({
      botToken: '12345:fixture',
      chatId: '-10012345',
      title: 'Test Alert',
      message: 'Healthy test',
      isTestFixture: true,
    });
    expect(fixtureRes.ok).toBe(true);

    let receivedChatId = '';
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          chat_id?: string;
        };
        receivedChatId = parsed.chat_id ?? '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const res = await sendTelegramNotification({
        botToken: '9999:AAHfixtureToken',
        chatId: '-100999888',
        title: 'API Outage',
        message: 'Check failing',
        apiBaseUrl: `http://127.0.0.1:${port}`,
      });
      expect(res.ok).toBe(true);
      expect(receivedChatId).toBe('-100999888');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
