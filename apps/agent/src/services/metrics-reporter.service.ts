import * as crypto from 'node:crypto';
import { AgentMetricIngestDto } from '@watchtower/validators';
import { StoredAgentCredentials } from '../authentication/credential-store';
import { collectCpuMetrics } from '../collectors/cpu.collector';
import { collectDiskMetrics } from '../collectors/disk.collector';
import { collectMemoryMetrics } from '../collectors/memory.collector';
import { NetworkCollector } from '../collectors/network.collector';
import { collectMonitoredProcesses } from '../collectors/process.collector';
import { collectMonitoredServices } from '../collectors/service.collector';
import { AgentConfig } from '../config/agent-config';
import { AgentLogger } from '../logging/agent-logger';
import { PlatformAdapter } from '../platform/platform-adapter';
import { OfflineTelemetryQueue } from '../storage/offline-queue';
import {
  AgentHttpClient,
  AgentHttpError,
  AgentNetworkError,
} from '../transport/http-client';

export class MetricsReporterService {
  private readonly networkCollector = new NetworkCollector();
  lastCollectorErrors = 0;

  constructor(
    private readonly config: AgentConfig,
    private readonly platformAdapter: PlatformAdapter,
    private readonly httpClient: AgentHttpClient,
    private readonly offlineQueue: OfflineTelemetryQueue,
    private readonly logger: AgentLogger,
  ) {}

  async collectSample(agentId: string): Promise<AgentMetricIngestDto> {
    const capabilities = this.platformAdapter.getCapabilities();
    let errorCount = 0;

    const [cpu, memory, disks, networks, processes, services] =
      await Promise.all([
        collectCpuMetrics(capabilities).catch((err) => {
          errorCount += 1;
          this.logger.warn('collector_cpu_error', { error: (err as Error).message });
          throw err;
        }),
        collectMemoryMetrics().catch((err) => {
          errorCount += 1;
          this.logger.warn('collector_memory_error', { error: (err as Error).message });
          throw err;
        }),
        collectDiskMetrics(),
        this.networkCollector.collect(),
        collectMonitoredProcesses(this.config.monitoredProcesses),
        collectMonitoredServices(
          this.config.monitoredServices,
          this.platformAdapter,
        ),
      ]);

    if (!cpu.supported) errorCount += 1;
    this.lastCollectorErrors = errorCount;

    return {
      agentId,
      idempotencyKey: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      metrics: {
        cpu: {
          usagePercent: cpu.usagePercent,
          logicalCores: cpu.logicalCores,
          physicalCores: cpu.physicalCores,
          loadAvg1m: cpu.loadAvg1m,
          loadAvg5m: cpu.loadAvg5m,
          loadAvg15m: cpu.loadAvg15m,
          supported: cpu.supported,
          unsupportedReason: cpu.unsupportedReason,
        },
        memory: {
          totalBytes: memory.totalBytes,
          usedBytes: memory.usedBytes,
          availableBytes: memory.availableBytes,
          utilizationPercent: memory.utilizationPercent,
          swapTotalBytes: memory.swapTotalBytes,
          swapUsedBytes: memory.swapUsedBytes,
          supported: memory.supported,
        },
        disks,
        networks,
        processes,
        services,
        capabilities: {
          platform: capabilities.platform,
          supportsLoadAverage: capabilities.supportsLoadAverage,
          serviceManager: capabilities.serviceManager,
        },
      },
    };
  }

  async collectAndDispatch(
    credentials: StoredAgentCredentials,
  ): Promise<{ delivered: boolean; queued: boolean; flushedCount: number }> {
    const sample = await this.collectSample(credentials.agentId);

    try {
      await this.httpClient.postJson(
        '/agents/metrics',
        sample,
        {
          agentId: credentials.agentId,
          agentCredential: credentials.agentCredential,
        },
        2,
      );

      const flushedCount = await this.flushOfflineQueue(credentials);
      return { delivered: true, queued: false, flushedCount };
    } catch (error) {
      if (error instanceof AgentHttpError && !error.retryable && error.statusCode < 500 && error.statusCode !== 429) {
        if (error.statusCode === 401 || error.statusCode === 403) {
          throw error;
        }
        // Payload validation or oversized single frame should not permanently block queue
        this.logger.warn('agent_metric_rejected', {
          statusCode: error.statusCode,
          code: error.code,
          error: error.message,
        });
        return { delivered: false, queued: false, flushedCount: 0 };
      }

      if (
        error instanceof AgentNetworkError ||
        (error instanceof AgentHttpError && error.retryable)
      ) {
        const depth = this.offlineQueue.enqueue(sample);
        this.logger.warn('agent_metric_buffered_offline', {
          agentId: credentials.agentId,
          queueDepth: depth,
        });
        return { delivered: false, queued: true, flushedCount: 0 };
      }

      throw error;
    }
  }

  async flushOfflineQueue(
    credentials: StoredAgentCredentials,
    batchLimit = 20,
  ): Promise<number> {
    const batch = this.offlineQueue.peekBatch(batchLimit);
    if (batch.length === 0) return 0;

    const sentKeys: string[] = [];
    for (const item of batch) {
      try {
        await this.httpClient.postJson(
          '/agents/metrics',
          item.payload,
          {
            agentId: credentials.agentId,
            agentCredential: credentials.agentCredential,
          },
          1,
        );
        sentKeys.push(item.idempotencyKey);
      } catch (err) {
        if (err instanceof AgentHttpError && err.statusCode === 400) {
          // Drop malformed stale queue entry cleanly rather than blocking FIFO flush
          sentKeys.push(item.idempotencyKey);
          continue;
        }
        break;
      }
    }

    if (sentKeys.length > 0) {
      this.offlineQueue.acknowledgeKeys(sentKeys);
      this.logger.info('agent_offline_queue_flushed', {
        flushedCount: sentKeys.length,
        remainingCount: this.offlineQueue.size(),
      });
    }

    return sentKeys.length;
  }
}
