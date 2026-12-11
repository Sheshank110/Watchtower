import * as os from 'node:os';
import si from 'systeminformation';
import { AgentHeartbeatResponseDto, AgentStatus } from '@watchtower/shared';
import { StoredAgentCredentials } from '../authentication/credential-store';
import { AGENT_VERSION } from '../config/agent-config';
import { AgentLogger } from '../logging/agent-logger';
import { AgentHttpClient } from '../transport/http-client';

export class HeartbeatService {
  private wasDisconnected = false;

  constructor(
    private readonly httpClient: AgentHttpClient,
    private readonly logger: AgentLogger,
  ) {}

  markDisconnected(): void {
    this.wasDisconnected = true;
  }

  async sendHeartbeat(params: {
    credentials: StoredAgentCredentials;
    queueDepth: number;
    collectorErrors: number;
  }): Promise<AgentHeartbeatResponseDto | null> {
    const { credentials, queueDepth, collectorErrors } = params;
    const osInfo = await si.osInfo().catch(() => null);
    const platform: 'linux' | 'win32' | 'darwin' =
      process.platform === 'win32' || process.platform === 'darwin'
        ? process.platform
        : 'linux';

    try {
      const res = await this.httpClient.postJson<AgentHeartbeatResponseDto>(
        '/agents/heartbeat',
        {
          agentId: credentials.agentId,
          hostname: os.hostname(),
          platform,
          osDistro: osInfo?.distro || os.type(),
          osRelease: osInfo?.release || os.release(),
          agentVersion: AGENT_VERSION,
          status:
            collectorErrors > 0 ? AgentStatus.DEGRADED : AgentStatus.ONLINE,
          timestamp: new Date().toISOString(),
          uptimeSeconds: Math.floor(os.uptime()),
          queueDepth,
          recoveredFromOffline: this.wasDisconnected,
          health: {
            collectorErrors,
            memoryRssBytes: process.memoryUsage().rss,
          },
        },
        {
          agentId: credentials.agentId,
          agentCredential: credentials.agentCredential,
        },
        1,
      );

      if (this.wasDisconnected || res.recoveredFromOffline) {
        this.logger.info('agent_communication_recovered', {
          agentId: credentials.agentId,
          queueDepth,
        });
      }
      this.wasDisconnected = false;
      return res;
    } catch (error) {
      this.wasDisconnected = true;
      this.logger.warn('agent_heartbeat_failed', {
        agentId: credentials.agentId,
        error: (error as Error).message,
      });
      throw error;
    }
  }
}
