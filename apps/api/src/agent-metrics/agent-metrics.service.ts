import {
  ForbiddenException,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  AgentStatus,
  IncidentStatus,
  Prisma,
} from '@watchtower/database';
import {
  persistAgentTelemetrySample,
  PersistAgentTelemetryInput,
} from '@watchtower/monitoring';
import {
  AgentHeartbeatResponseDto,
  AgentRotatedCredentialDto,
  AgentStatus as SharedAgentStatus,
  ErrorCodes,
} from '@watchtower/shared';
import { AgentHeartbeatDto, AgentMetricIngestDto } from '@watchtower/validators';
import { AuthenticatedAgentPrincipal } from '../agent-authentication/agent-auth.decorator';
import { AgentsService } from '../agents/agents.service';
import { AuditService } from '../audit/audit.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { AgentTelemetryQueueService } from './agent-telemetry-queue.service';

@Injectable()
export class AgentMetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
    private readonly agentsService: AgentsService,
    private readonly telemetryQueue: AgentTelemetryQueueService,
  ) {}

  async recordHeartbeat(params: {
    agent: AuthenticatedAgentPrincipal;
    dto: AgentHeartbeatDto;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<AgentHeartbeatResponseDto> {
    const { agent, dto, ipAddress, userAgent } = params;

    if (dto.agentId !== agent.id) {
      throw new ForbiddenException({
        code: ErrorCodes.TENANT_MISMATCH,
        message: 'Heartbeat agentId does not match authenticated agent identity',
      });
    }

    const now = new Date();
    const reportedAt = new Date(dto.timestamp);
    const nextStatus = dto.status as AgentStatus;

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.agent.findUniqueOrThrow({
        where: { id: agent.id },
      });

      const wasOffline = current.status === AgentStatus.OFFLINE;
      const recovered =
        wasOffline &&
        (nextStatus === AgentStatus.ONLINE || nextStatus === AgentStatus.DEGRADED);

      await tx.agentHeartbeat.create({
        data: {
          organizationId: agent.organizationId,
          agentId: agent.id,
          status: nextStatus,
          agentVersion: dto.agentVersion,
          uptimeSeconds: dto.uptimeSeconds ?? null,
          queueDepth: dto.queueDepth,
          recoveredFromOffline: recovered || dto.recoveredFromOffline,
          metadata: (dto.health ?? undefined) as Prisma.InputJsonValue | undefined,
          reportedAt,
        },
      });

      const updated = await tx.agent.update({
        where: { id: agent.id },
        data: {
          status: nextStatus,
          hostname: dto.hostname,
          osDistro: dto.osDistro,
          osRelease: dto.osRelease,
          agentVersion: dto.agentVersion,
          lastHeartbeatAt: now,
          lastSuccessfulCommunicationAt: now,
          ...(ipAddress ? { ipAddress } : {}),
        },
      });

      if (recovered) {
        const openIncidents = await tx.incident.findMany({
          where: {
            agentId: agent.id,
            status: {
              in: [
                IncidentStatus.OPEN,
                IncidentStatus.TRIGGERED,
                IncidentStatus.ACKNOWLEDGED,
              ],
            },
          },
        });

        for (const incident of openIncidents) {
          await tx.incident.update({
            where: { id: incident.id },
            data: {
              status: IncidentStatus.RESOLVED,
              resolvedAt: now,
              lastObservedAt: now,
            },
          });

          await tx.incidentEvent.create({
            data: {
              incidentId: incident.id,
              eventType: 'AGENT_RECOVERED',
              message: `Agent reconnected and resumed heartbeats at ${now.toISOString()}`,
            },
          });
        }

        await this.auditService.log(
          {
            organizationId: agent.organizationId,
            userId: null,
            action: 'AGENT_RECOVERED',
            entity: 'Agent',
            entityId: agent.id,
            metadata: { hostname: updated.hostname },
            ipAddress,
            userAgent,
          },
          tx,
        );
      }

      return {
        accepted: true,
        agentId: updated.id,
        status: updated.status as SharedAgentStatus,
        recoveredFromOffline: recovered,
        config: {
          heartbeatIntervalSeconds: updated.heartbeatIntervalSeconds,
          metricsIntervalSeconds: updated.metricsIntervalSeconds,
          missedHeartbeatThreshold: updated.missedHeartbeatThreshold,
          monitoredProcesses: updated.monitoredProcesses,
          monitoredServices: updated.monitoredServices,
        },
      };
    });
  }

  async ingestMetrics(params: {
    agent: AuthenticatedAgentPrincipal;
    dto: AgentMetricIngestDto;
    payloadBytes: number;
  }): Promise<{
    accepted: true;
    agentId: string;
    idempotencyKey: string;
    mode: 'queued' | 'persisted';
    deduplicated: boolean;
    metricId: string | null;
  }> {
    const { agent, dto, payloadBytes } = params;

    if (payloadBytes > this.config.agentMaxPayloadBytes) {
      throw new PayloadTooLargeException({
        code: ErrorCodes.PAYLOAD_TOO_LARGE,
        message: `Agent metric payload exceeds maximum size of ${this.config.agentMaxPayloadBytes} bytes`,
      });
    }

    if (dto.agentId !== agent.id) {
      throw new ForbiddenException({
        code: ErrorCodes.TENANT_MISMATCH,
        message: 'Metric payload agentId does not match authenticated agent identity',
      });
    }

    const telemetryPayload: PersistAgentTelemetryInput = {
      agentId: agent.id,
      organizationId: agent.organizationId,
      idempotencyKey: dto.idempotencyKey,
      timestamp: dto.timestamp,
      metrics: {
        cpu: dto.metrics.cpu,
        memory: dto.metrics.memory,
        disks: dto.metrics.disks,
        networks: dto.metrics.networks,
        processes: dto.metrics.processes,
        services: dto.metrics.services,
        capabilities: dto.metrics.capabilities ?? null,
      },
    };

    const existing = await this.prisma.agentMetric.findFirst({
      where: {
        agentId: agent.id,
        idempotencyKey: dto.idempotencyKey,
      },
      select: { id: true },
    });

    if (existing) {
      return {
        accepted: true,
        agentId: agent.id,
        idempotencyKey: dto.idempotencyKey,
        mode: 'persisted',
        deduplicated: true,
        metricId: existing.id,
      };
    }

    const queued = await this.telemetryQueue.enqueueTelemetry(telemetryPayload);
    if (queued) {
      return {
        accepted: true,
        agentId: agent.id,
        idempotencyKey: dto.idempotencyKey,
        mode: 'queued',
        deduplicated: false,
        metricId: null,
      };
    }

    const persisted = await persistAgentTelemetrySample(
      this.prisma,
      telemetryPayload,
    );

    return {
      accepted: true,
      agentId: agent.id,
      idempotencyKey: dto.idempotencyKey,
      mode: 'persisted',
      deduplicated: persisted.deduplicated,
      metricId: persisted.metricId,
    };
  }

  async rotateSelfCredential(params: {
    agent: AuthenticatedAgentPrincipal;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<AgentRotatedCredentialDto> {
    return this.agentsService.rotateAgentCredentials({
      organizationId: params.agent.organizationId,
      agentId: params.agent.id,
      userId: null,
      meta: {
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      },
    });
  }
}
