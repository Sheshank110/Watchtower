import { AgentEnrolledResponseDto } from '@watchtower/shared';
import {
  AgentCredentialStore,
  StoredAgentCredentials,
} from '../authentication/credential-store';
import { collectHardwareInfo } from '../collectors/hardware.collector';
import { AgentConfig, saveAgentConfig } from '../config/agent-config';
import { AgentLogger } from '../logging/agent-logger';
import { AgentHttpClient } from '../transport/http-client';

export class EnrollmentService {
  constructor(
    private readonly config: AgentConfig,
    private readonly httpClient: AgentHttpClient,
    private readonly credentialStore: AgentCredentialStore,
    private readonly logger: AgentLogger,
  ) {}

  async enroll(enrollmentToken: string): Promise<StoredAgentCredentials> {
    const existing = await this.credentialStore.load();
    if (existing) {
      throw new Error(
        `Agent is already enrolled (agentId=${existing.agentId}). Run uninstall/cleanup before re-enrolling.`,
      );
    }

    const hardware = await collectHardwareInfo();

    const response = await this.httpClient.postJson<AgentEnrolledResponseDto>(
      '/agents/enroll',
      {
        enrollmentToken: enrollmentToken.trim(),
        ...hardware,
      },
      undefined,
      1,
    );

    const stored: StoredAgentCredentials = {
      agentId: response.agentId,
      organizationId: response.organizationId,
      agentCredential: response.agentCredential,
      credentialPrefix: response.credentialPrefix,
      apiBaseUrl: this.config.apiBaseUrl,
      enrolledAt: new Date().toISOString(),
    };

    await this.credentialStore.save(stored);
    saveAgentConfig({
      ...this.config,
      heartbeatIntervalSeconds: response.heartbeatIntervalSeconds,
      metricsIntervalSeconds: response.metricsIntervalSeconds,
    });

    this.logger.info('agent_enrolled', {
      agentId: stored.agentId,
      organizationId: stored.organizationId,
      credentialPrefix: stored.credentialPrefix,
    });

    return stored;
  }
}
