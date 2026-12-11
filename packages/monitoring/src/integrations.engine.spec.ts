import * as http from 'node:http';
import {
  IntegrationCategory,
  IntegrationHealthStatus,
} from '@watchtower/shared';
import { decryptSecret, encryptSecret } from './encryption.util';
import { runExternalIntegrationAction } from './integrations.engine';

describe('Encryption Utility & External Integration Adapters', () => {
  it('encrypts and decrypts secrets using AES-256-GCM and rejects tampered ciphertext', () => {
    const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const secret = 'snmp-v3-auth-secret-passphrase!';

    const encrypted = encryptSecret(secret, key);
    expect(encrypted).toMatch(/^enc:v1:/);
    expect(encrypted).not.toContain(secret);

    const decrypted = decryptSecret(encrypted, key);
    expect(decrypted).toBe(secret);

    const parts = encrypted.split(':');
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}:deadbeef`;
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it('executes controlled test fixture integration cleanly and clearly handles simulated failures', async () => {
    const okRes = await runExternalIntegrationAction('test', {
      integrationId: 'int-1',
      vendor: 'watchtower-fixture',
      category: IntegrationCategory.WEBHOOK_FIXTURE,
      config: {},
      isTestFixture: true,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.healthStatus).toBe(IntegrationHealthStatus.HEALTHY);
    expect(okRes.summary).toContain('test fixture');

    const failRes = await runExternalIntegrationAction('sync', {
      integrationId: 'int-1',
      vendor: 'watchtower-fixture',
      category: IntegrationCategory.WEBHOOK_FIXTURE,
      config: { simulateFailure: true },
      isTestFixture: true,
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.healthStatus).toBe(IntegrationHealthStatus.ERROR);
  });

  it('probes an HTTP vendor health endpoint via httpVendorHealthAdapter when opted in to local test server', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const result = await runExternalIntegrationAction('test', {
        integrationId: 'int-http-1',
        vendor: 'axis-camera-health',
        category: IntegrationCategory.CAMERA,
        config: { healthUrl: `http://127.0.0.1:${port}/health` },
        isTestFixture: false,
        allowPrivateNetworkTargets: true,
      });

      expect(result.ok).toBe(true);
      expect(result.healthStatus).toBe(IntegrationHealthStatus.HEALTHY);
      expect(result.summary).toContain('HTTP 200');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
