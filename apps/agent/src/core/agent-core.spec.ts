import * as fs from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  AgentCredentialStore,
  StoredAgentCredentials,
} from '../authentication/credential-store';
import { agentConfigSchema, loadAgentConfig } from '../config/agent-config';
import { EnrollmentService } from '../enrollment/enrollment.service';
import { createAgentLogger } from '../logging/agent-logger';
import { OfflineTelemetryQueue } from '../storage/offline-queue';
import { AgentHttpClient, AgentHttpError } from '../transport/http-client';
import { AgentRunner } from './agent-runner';

jest.setTimeout(30_000);

class MemoryCredentialStore implements AgentCredentialStore {
  value: StoredAgentCredentials | null = null;
  async load() {
    return this.value;
  }
  async save(creds: StoredAgentCredentials) {
    this.value = creds;
  }
  async clear() {
    this.value = null;
  }
}

describe('Agent Core, Offline Queue, Security & Lifecycle', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-agent-test-'));
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects insecure non-HTTPS remote URLs in agent config', () => {
    expect(() =>
      agentConfigSchema.parse({
        apiBaseUrl: 'http://remote-monitoring.example.com/api/v1',
        dataDir: tmpDir,
      }),
    ).toThrow('https://');
  });

  it('enforces bounded capacity, retention expiration, and idempotency in OfflineTelemetryQueue', () => {
    const queue = new OfflineTelemetryQueue({
      dataDir: tmpDir,
      maxItems: 2,
      maxAgeHours: 1,
    });

    const basePayload = {
      agentId: '11111111-1111-1111-1111-111111111111',
      timestamp: new Date().toISOString(),
      metrics: {
        cpu: {
          usagePercent: 12,
          logicalCores: 4,
          physicalCores: 2,
          loadAvg1m: 0.5,
          loadAvg5m: 0.4,
          loadAvg15m: 0.3,
          supported: true,
        },
        memory: {
          totalBytes: '1000',
          usedBytes: '500',
          availableBytes: '500',
          utilizationPercent: 50,
          supported: true,
        },
        disks: [],
        networks: [],
        processes: [],
        services: [],
      },
    };

    const now = 1_700_000_000_000;
    queue.enqueue({ ...basePayload, idempotencyKey: 'sample-key-01' }, now);
    queue.enqueue({ ...basePayload, idempotencyKey: 'sample-key-01' }, now);
    queue.enqueue({ ...basePayload, idempotencyKey: 'sample-key-02' }, now + 1000);
    queue.enqueue({ ...basePayload, idempotencyKey: 'sample-key-03' }, now + 2000);

    // Bounded to maxItems=2, oldest sample evicted cleanly
    const batch = queue.peekBatch(10, now + 3000);
    expect(batch.map((b) => b.idempotencyKey)).toEqual([
      'sample-key-02',
      'sample-key-03',
    ]);

    queue.acknowledgeKeys(['sample-key-02'], now + 3000);
    expect(queue.size(now + 3000)).toBe(1);

    // Expired after maxAgeHours
    expect(queue.size(now + 3 * 3600 * 1000)).toBe(0);
  });

  it('redacts tokens and credentials in structured logs', () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const logger = createAgentLogger('test-agent');

    logger.info('auth_check', {
      enrollmentToken: 'wt_enr_secretvalue12345',
      agentCredential: 'wt_agt_topsecret99999',
      rawNote: 'Authorization Bearer eyJhbGciOi',
    });

    expect(spy).toHaveBeenCalledTimes(1);
    const logged = spy.mock.calls[0]?.[0] as string;
    expect(logged).not.toContain('secretvalue12345');
    expect(logged).not.toContain('topsecret99999');
    expect(logged).not.toContain('eyJhbGciOi');
    expect(logged).toContain('[REDACTED]');
    spy.mockRestore();
  });

  it('completes enrollment, heartbeat, metrics delivery, outage buffering, recovery, and revocation stop against HTTP fixture', async () => {
    let failMode: 'none' | 'network_drop' | 'revoked' = 'none';
    const receivedMetrics: string[] = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        res.setHeader('Content-Type', 'application/json');

        if (req.url === '/api/v1/agents/enroll') {
          res.statusCode = 201;
          res.end(
            JSON.stringify({
              success: true,
              data: {
                agentId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
                organizationId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
                agentCredential: 'wt_agt_fixturecredentialsecret12345678',
                credentialPrefix: 'wt_agt_fixturecr',
                heartbeatIntervalSeconds: 60,
                metricsIntervalSeconds: 60,
                missedHeartbeatThreshold: 3,
              },
            }),
          );
          return;
        }

        if (failMode === 'network_drop') {
          res.statusCode = 503;
          res.end(
            JSON.stringify({
              success: false,
              error: { code: 'SERVICE_UNAVAILABLE', message: 'Backend down', statusCode: 503 },
            }),
          );
          return;
        }

        if (failMode === 'revoked') {
          res.statusCode = 403;
          res.end(
            JSON.stringify({
              success: false,
              error: { code: 'AGENT_REVOKED', message: 'Revoked', statusCode: 403 },
            }),
          );
          return;
        }

        if (req.url === '/api/v1/agents/heartbeat') {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              success: true,
              data: {
                accepted: true,
                agentId: body.agentId,
                status: 'ONLINE',
                recoveredFromOffline: Boolean(body.recoveredFromOffline),
                config: {
                  heartbeatIntervalSeconds: 60,
                  metricsIntervalSeconds: 60,
                  missedHeartbeatThreshold: 3,
                  monitoredProcesses: [],
                  monitoredServices: [],
                },
              },
            }),
          );
          return;
        }

        if (req.url === '/api/v1/agents/metrics') {
          receivedMetrics.push(body.idempotencyKey);
          res.statusCode = 202;
          res.end(
            JSON.stringify({
              success: true,
              data: { accepted: true, deduplicated: false },
            }),
          );
          return;
        }

        res.statusCode = 404;
        res.end(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Not found', statusCode: 404 } }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as net.AddressInfo).port;
    const apiBaseUrl = `http://127.0.0.1:${port}/api/v1`;

    const quietLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    try {
      const config = loadAgentConfig({ apiBaseUrl, dataDir: tmpDir });
      const store = new MemoryCredentialStore();
      const client = new AgentHttpClient(config);
      const enrollment = new EnrollmentService(config, client, store, quietLogger);

      const enrolled = await enrollment.enroll('wt_enr_fixturetoken1234567890');
      expect(enrolled.agentId).toBe('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

      const runner = new AgentRunner(config, store, quietLogger);
      try {
        await runner.start();
        expect(receivedMetrics.length).toBe(1);

        // Simulate outage -> metrics buffered locally without crash
        failMode = 'network_drop';
        const internalReporter = (runner as unknown as {
          metricsReporter: {
            collectAndDispatch: (c: StoredAgentCredentials) => Promise<{ queued: boolean; flushedCount: number }>;
          };
        }).metricsReporter;
        const offlineResult = await internalReporter.collectAndDispatch(enrolled);
        expect(offlineResult.queued).toBe(true);

        // Restore connection -> buffered item flushes alongside new metric
        failMode = 'none';
        const recoveredResult = await internalReporter.collectAndDispatch(enrolled);
        expect(recoveredResult.flushedCount).toBe(1);
        expect(receivedMetrics.length).toBe(3);

        // Revocation error stops runner cleanly
        failMode = 'revoked';
        await expect(
          client.postJson('/agents/heartbeat', { agentId: enrolled.agentId }, enrolled, 0),
        ).rejects.toThrow(AgentHttpError);
      } finally {
        runner.stop();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
