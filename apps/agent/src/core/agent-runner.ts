import { AgentRotatedCredentialDto } from '@watchtower/shared';
import {
  AgentCredentialStore,
  StoredAgentCredentials,
} from '../authentication/credential-store';
import { AgentConfig, AGENT_VERSION, saveAgentConfig } from '../config/agent-config';
import { HeartbeatService } from '../heartbeat/heartbeat.service';
import { AgentLogger } from '../logging/agent-logger';
import { createPlatformAdapter, PlatformAdapter } from '../platform/platform-adapter';
import { MetricsReporterService } from '../services/metrics-reporter.service';
import { OfflineTelemetryQueue } from '../storage/offline-queue';
import { AgentHttpClient, AgentHttpError } from '../transport/http-client';

export class AgentRunner {
  private readonly platformAdapter: PlatformAdapter;
  private readonly httpClient: AgentHttpClient;
  private readonly offlineQueue: OfflineTelemetryQueue;
  private readonly heartbeatService: HeartbeatService;
  private readonly metricsReporter: MetricsReporterService;

  private credentials: StoredAgentCredentials | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private metricsTimer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private config: AgentConfig,
    private readonly credentialStore: AgentCredentialStore,
    private readonly logger: AgentLogger,
  ) {
    this.platformAdapter = createPlatformAdapter();
    this.httpClient = new AgentHttpClient(config);
    this.offlineQueue = new OfflineTelemetryQueue({
      dataDir: config.dataDir,
      maxItems: config.offlineQueueMaxItems,
      maxAgeHours: config.offlineQueueMaxAgeHours,
      maxBytes: config.offlineQueueMaxBytes,
    });
    this.heartbeatService = new HeartbeatService(this.httpClient, logger);
    this.metricsReporter = new MetricsReporterService(
      config,
      this.platformAdapter,
      this.httpClient,
      this.offlineQueue,
      logger,
    );
  }

  async start(): Promise<void> {
    if (this.running) return;
    const creds = await this.credentialStore.load();
    if (!creds) {
      throw new Error(
        'No Watchtower agent credentials found. Run "watchtower-agent enroll --token <token>" first.',
      );
    }

    this.credentials = creds;
    this.running = true;

    this.logger.info('agent_starting', {
      agentId: creds.agentId,
      organizationId: creds.organizationId,
      version: AGENT_VERSION,
      platform: this.platformAdapter.getCapabilities().platform,
      serviceManager: this.platformAdapter.getCapabilities().serviceManager,
      heartbeatIntervalSeconds: this.config.heartbeatIntervalSeconds,
      metricsIntervalSeconds: this.config.metricsIntervalSeconds,
    });

    await this.runHeartbeatTick();
    await this.runMetricsTick();

    this.scheduleTimers();
  }

  private scheduleTimers(): void {
    if (!this.running) return;
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.metricsTimer) clearInterval(this.metricsTimer);

    this.heartbeatTimer = setInterval(() => {
      void this.runHeartbeatTick();
    }, this.config.heartbeatIntervalSeconds * 1000);

    this.metricsTimer = setInterval(() => {
      void this.runMetricsTick();
    }, this.config.metricsIntervalSeconds * 1000);
  }

  private async runHeartbeatTick(): Promise<void> {
    if (!this.running || !this.credentials) return;
    try {
      const response = await this.heartbeatService.sendHeartbeat({
        credentials: this.credentials,
        queueDepth: this.offlineQueue.size(),
        collectorErrors: this.metricsReporter.lastCollectorErrors,
      });

      if (response) {
        const nextHeartbeat = response.config.heartbeatIntervalSeconds;
        const nextMetrics = response.config.metricsIntervalSeconds;
        const intervalsChanged =
          nextHeartbeat !== this.config.heartbeatIntervalSeconds ||
          nextMetrics !== this.config.metricsIntervalSeconds;

        this.config = {
          ...this.config,
          heartbeatIntervalSeconds: nextHeartbeat,
          metricsIntervalSeconds: nextMetrics,
          monitoredProcesses: response.config.monitoredProcesses,
          monitoredServices: response.config.monitoredServices,
        };

        if (intervalsChanged) {
          saveAgentConfig(this.config);
          this.scheduleTimers();
        }
      }
    } catch (error) {
      this.handleFatalAuthError(error);
    }
  }

  private async runMetricsTick(): Promise<void> {
    if (!this.running || !this.credentials) return;
    try {
      await this.metricsReporter.collectAndDispatch(this.credentials);
    } catch (error) {
      this.handleFatalAuthError(error);
    }
  }

  private handleFatalAuthError(error: unknown): void {
    if (
      error instanceof AgentHttpError &&
      (error.statusCode === 401 || error.statusCode === 403)
    ) {
      this.logger.error('agent_authentication_revoked', {
        statusCode: error.statusCode,
        code: error.code,
        message: error.message,
      });
      this.stop();
    }
  }

  async rotateCredentials(): Promise<StoredAgentCredentials> {
    const creds = await this.credentialStore.load();
    if (!creds) {
      throw new Error('Agent is not enrolled');
    }

    const rotated = await this.httpClient.postJson<AgentRotatedCredentialDto>(
      '/agents/rotate-credentials',
      {},
      {
        agentId: creds.agentId,
        agentCredential: creds.agentCredential,
      },
      1,
    );

    const updated: StoredAgentCredentials = {
      ...creds,
      agentCredential: rotated.rawCredential,
      credentialPrefix: rotated.credential.keyPrefix,
    };
    await this.credentialStore.save(updated);
    this.credentials = updated;

    this.logger.info('agent_credentials_rotated', {
      agentId: updated.agentId,
      credentialPrefix: updated.credentialPrefix,
    });
    return updated;
  }

  async runDiagnostics() {
    const creds = await this.credentialStore.load();
    const capabilities = this.platformAdapter.getCapabilities();
    const sample = await this.metricsReporter.collectSample(
      creds?.agentId || '00000000-0000-0000-0000-000000000000',
    );
    return {
      enrolled: Boolean(creds),
      agentId: creds?.agentId ?? null,
      credentialPrefix: creds?.credentialPrefix ?? null,
      capabilities,
      offlineQueueDepth: this.offlineQueue.size(),
      samplePreview: sample,
    };
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.metricsTimer) {
      clearInterval(this.metricsTimer);
      this.metricsTimer = null;
    }
    this.logger.info('agent_stopped', {
      agentId: this.credentials?.agentId ?? null,
      bufferedItems: this.offlineQueue.size(),
    });
  }
}
