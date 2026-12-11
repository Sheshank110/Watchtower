import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AgentCredentialStatus,
  AgentStatus,
  IncidentStatus,
  Prisma,
} from '@watchtower/database';
import {
  AgentCredentialInfoDto,
  AgentCredentialStatus as SharedAgentCredentialStatus,
  AgentDto,
  AgentMetricSampleDto,
  AgentProcessDto,
  AgentRotatedCredentialDto,
  AgentServiceDto,
  AgentStatus as SharedAgentStatus,
  AgentStatusSummaryDto,
  ErrorCodes,
  PaginationMeta,
} from '@watchtower/shared';
import {
  ListAgentMetricsQueryDto,
  ListAgentsQueryDto,
  UpdateAgentConfigDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { generateBase62, sha256Hash } from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';

export interface AgentAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapMetricRow(row: {
  id: string;
  agentId: string;
  organizationId: string;
  cpuUsagePercent: number | null;
  cpuLogicalCores: number;
  cpuPhysicalCores: number | null;
  loadAvg1m: number | null;
  loadAvg5m: number | null;
  loadAvg15m: number | null;
  memoryTotalBytes: bigint;
  memoryUsedBytes: bigint;
  memoryFreeBytes: bigint;
  memoryUsagePercent: number;
  swapTotalBytes: bigint | null;
  swapUsedBytes: bigint | null;
  diskUsageJson: unknown;
  networkIoJson: unknown;
  capabilitiesJson: unknown;
  collectedAt: Date;
}): AgentMetricSampleDto {
  return {
    id: row.id,
    agentId: row.agentId,
    organizationId: row.organizationId,
    cpuUsagePercent: row.cpuUsagePercent,
    cpuLogicalCores: row.cpuLogicalCores,
    cpuPhysicalCores: row.cpuPhysicalCores,
    loadAvg1m: row.loadAvg1m,
    loadAvg5m: row.loadAvg5m,
    loadAvg15m: row.loadAvg15m,
    memoryTotalBytes: row.memoryTotalBytes.toString(),
    memoryUsedBytes: row.memoryUsedBytes.toString(),
    memoryAvailableBytes: row.memoryFreeBytes.toString(),
    memoryUsagePercent: row.memoryUsagePercent,
    swapTotalBytes: row.swapTotalBytes !== null ? row.swapTotalBytes.toString() : null,
    swapUsedBytes: row.swapUsedBytes !== null ? row.swapUsedBytes.toString() : null,
    diskUsage: Array.isArray(row.diskUsageJson)
      ? (row.diskUsageJson as Array<Record<string, unknown>>)
      : [],
    networkIo: Array.isArray(row.networkIoJson)
      ? (row.networkIoJson as Array<Record<string, unknown>>)
      : [],
    capabilities:
      row.capabilitiesJson && typeof row.capabilitiesJson === 'object'
        ? (row.capabilitiesJson as Record<string, unknown>)
        : null,
    collectedAt: row.collectedAt.toISOString(),
  };
}

function mapCredentialRow(row: {
  id: string;
  agentId: string;
  keyPrefix: string;
  status: string;
  lastUsedAt: Date | null;
  rotatedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}): AgentCredentialInfoDto {
  return {
    id: row.id,
    agentId: row.agentId,
    keyPrefix: row.keyPrefix,
    status: row.status as SharedAgentCredentialStatus,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    rotatedAt: row.rotatedAt ? row.rotatedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapAgentRow(
  agent: {
    id: string;
    organizationId: string;
    hostname: string;
    platform: string;
    osDistro: string;
    osRelease: string;
    architecture: string;
    manufacturer: string | null;
    deviceModel: string | null;
    cpuModel: string | null;
    cpuCores: number;
    totalMemoryBytes: bigint;
    diskSummaryJson: unknown;
    agentVersion: string;
    status: string;
    heartbeatIntervalSeconds: number;
    metricsIntervalSeconds: number;
    missedHeartbeatThreshold: number;
    monitoredProcesses: string[];
    monitoredServices: string[];
    lastHeartbeatAt: Date | null;
    lastSuccessfulCommunicationAt: Date | null;
    enrolledAt: Date | null;
    revokedAt: Date | null;
    ipAddress: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  relations?: {
    latestMetric?: Parameters<typeof mapMetricRow>[0] | null;
    processes?: Array<{
      id: string;
      pid: number;
      name: string;
      cpuPercent: number | null;
      memoryPercent: number | null;
      memoryBytes: bigint | null;
      state: string;
    }>;
    services?: Array<{
      id: string;
      name: string;
      displayName: string | null;
      status: string;
      activeState: string | null;
      supported: boolean;
      unsupportedReason: string | null;
    }>;
    credentials?: Array<Parameters<typeof mapCredentialRow>[0]>;
  },
): AgentDto {
  const processes: AgentProcessDto[] | undefined = relations?.processes?.map((p) => ({
    id: p.id,
    pid: p.pid,
    name: p.name,
    cpuPercent: p.cpuPercent,
    memoryPercent: p.memoryPercent,
    memoryBytes: p.memoryBytes !== null ? p.memoryBytes.toString() : null,
    state: p.state,
  }));

  const services: AgentServiceDto[] | undefined = relations?.services?.map((s) => ({
    id: s.id,
    name: s.name,
    displayName: s.displayName,
    status: s.status,
    activeState: s.activeState,
    supported: s.supported,
    unsupportedReason: s.unsupportedReason,
  }));

  return {
    id: agent.id,
    organizationId: agent.organizationId,
    hostname: agent.hostname,
    platform: agent.platform,
    osDistro: agent.osDistro,
    osRelease: agent.osRelease,
    architecture: agent.architecture,
    manufacturer: agent.manufacturer,
    deviceModel: agent.deviceModel,
    cpuModel: agent.cpuModel,
    cpuCores: agent.cpuCores,
    totalMemoryBytes: agent.totalMemoryBytes.toString(),
    diskSummary: Array.isArray(agent.diskSummaryJson)
      ? (agent.diskSummaryJson as Array<Record<string, unknown>>)
      : [],
    agentVersion: agent.agentVersion,
    status: agent.status as SharedAgentStatus,
    heartbeatIntervalSeconds: agent.heartbeatIntervalSeconds,
    metricsIntervalSeconds: agent.metricsIntervalSeconds,
    missedHeartbeatThreshold: agent.missedHeartbeatThreshold,
    monitoredProcesses: agent.monitoredProcesses,
    monitoredServices: agent.monitoredServices,
    lastHeartbeatAt: agent.lastHeartbeatAt ? agent.lastHeartbeatAt.toISOString() : null,
    lastSuccessfulCommunicationAt: agent.lastSuccessfulCommunicationAt
      ? agent.lastSuccessfulCommunicationAt.toISOString()
      : null,
    enrolledAt: agent.enrolledAt ? agent.enrolledAt.toISOString() : null,
    revokedAt: agent.revokedAt ? agent.revokedAt.toISOString() : null,
    ipAddress: agent.ipAddress,
    createdAt: agent.createdAt.toISOString(),
    updatedAt: agent.updatedAt.toISOString(),
    ...(relations?.latestMetric !== undefined
      ? {
          latestMetric: relations.latestMetric
            ? mapMetricRow(relations.latestMetric)
            : null,
        }
      : {}),
    ...(processes ? { processes } : {}),
    ...(services ? { services } : {}),
    ...(relations?.credentials
      ? { credentials: relations.credentials.map(mapCredentialRow) }
      : {}),
  };
}

@Injectable()
export class AgentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private async requireAgent(organizationId: string, agentId: string) {
    const agent = await this.prisma.forTenant(organizationId).agent.findFirst({
      where: {
        id: agentId,
        organizationId,
        deletedAt: null,
      },
    });

    if (!agent) {
      throw new NotFoundException({
        code: ErrorCodes.AGENT_NOT_FOUND,
        message: 'Agent not found in this organization',
      });
    }

    return agent;
  }

  async listAgents(
    organizationId: string,
    query: ListAgentsQueryDto,
  ): Promise<{ agents: AgentDto[]; meta: PaginationMeta }> {
    const where: Prisma.AgentWhereInput = {
      organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status as AgentStatus } : {}),
      ...(query.search
        ? {
            OR: [
              { hostname: { contains: query.search, mode: 'insensitive' } },
              { osDistro: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const tenantDb = this.prisma.forTenant(organizationId);
    const [rows, total] = await Promise.all([
      tenantDb.agent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
      tenantDb.agent.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      agents: rows.map((row) => mapAgentRow(row)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
  }

  async getAgentDetails(organizationId: string, agentId: string): Promise<AgentDto> {
    const agent = await this.requireAgent(organizationId, agentId);

    const [latestMetrics, processes, services, credentials] = await Promise.all([
      this.prisma.agentMetric.findMany({
        where: { agentId: agent.id, organizationId },
        orderBy: { collectedAt: 'desc' },
        take: 1,
      }),
      this.prisma.serverProcess.findMany({
        where: { agentId: agent.id },
        orderBy: { name: 'asc' },
      }),
      this.prisma.serverService.findMany({
        where: { agentId: agent.id },
        orderBy: { name: 'asc' },
      }),
      this.prisma.agentCredential.findMany({
        where: { agentId: agent.id, organizationId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    return mapAgentRow(agent, {
      latestMetric: latestMetrics[0] ?? null,
      processes,
      services,
      credentials,
    });
  }

  async getAgentStatus(
    organizationId: string,
    agentId: string,
  ): Promise<AgentStatusSummaryDto> {
    const agent = await this.requireAgent(organizationId, agentId);
    const heartbeatLagSeconds = agent.lastHeartbeatAt
      ? Math.max(
          0,
          Math.floor((Date.now() - agent.lastHeartbeatAt.getTime()) / 1000),
        )
      : null;

    return {
      agentId: agent.id,
      organizationId: agent.organizationId,
      hostname: agent.hostname,
      status: agent.status as SharedAgentStatus,
      agentVersion: agent.agentVersion,
      heartbeatIntervalSeconds: agent.heartbeatIntervalSeconds,
      missedHeartbeatThreshold: agent.missedHeartbeatThreshold,
      lastHeartbeatAt: agent.lastHeartbeatAt
        ? agent.lastHeartbeatAt.toISOString()
        : null,
      lastSuccessfulCommunicationAt: agent.lastSuccessfulCommunicationAt
        ? agent.lastSuccessfulCommunicationAt.toISOString()
        : null,
      heartbeatLagSeconds,
      enrolledAt: agent.enrolledAt ? agent.enrolledAt.toISOString() : null,
      revokedAt: agent.revokedAt ? agent.revokedAt.toISOString() : null,
    };
  }

  async listAgentMetrics(
    organizationId: string,
    agentId: string,
    query: ListAgentMetricsQueryDto,
  ): Promise<{ metrics: AgentMetricSampleDto[]; meta: PaginationMeta }> {
    await this.requireAgent(organizationId, agentId);
    const tenantDb = this.prisma.forTenant(organizationId);
    const where: Prisma.AgentMetricWhereInput = { organizationId, agentId };
    const skip = (query.page - 1) * query.limit;

    const [rows, total] = await Promise.all([
      tenantDb.agentMetric.findMany({
        where,
        orderBy: { collectedAt: 'desc' },
        skip,
        take: query.limit,
      }),
      tenantDb.agentMetric.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      metrics: rows.map(mapMetricRow),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
  }

  async updateAgentConfig(params: {
    organizationId: string;
    agentId: string;
    userId: string;
    dto: UpdateAgentConfigDto;
    meta: AgentAuditMeta;
  }): Promise<AgentDto> {
    const { organizationId, agentId, userId, dto, meta } = params;
    const existing = await this.requireAgent(organizationId, agentId);

    const updated = await this.prisma.agent.update({
      where: { id: existing.id },
      data: {
        ...(dto.heartbeatIntervalSeconds !== undefined
          ? { heartbeatIntervalSeconds: dto.heartbeatIntervalSeconds }
          : {}),
        ...(dto.metricsIntervalSeconds !== undefined
          ? { metricsIntervalSeconds: dto.metricsIntervalSeconds }
          : {}),
        ...(dto.missedHeartbeatThreshold !== undefined
          ? { missedHeartbeatThreshold: dto.missedHeartbeatThreshold }
          : {}),
        ...(dto.monitoredProcesses !== undefined
          ? { monitoredProcesses: dto.monitoredProcesses }
          : {}),
        ...(dto.monitoredServices !== undefined
          ? { monitoredServices: dto.monitoredServices }
          : {}),
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'AGENT_CONFIG_UPDATED',
      entity: 'Agent',
      entityId: existing.id,
      metadata: {
        heartbeatIntervalSeconds: updated.heartbeatIntervalSeconds,
        metricsIntervalSeconds: updated.metricsIntervalSeconds,
        monitoredProcessesCount: updated.monitoredProcesses.length,
        monitoredServicesCount: updated.monitoredServices.length,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return mapAgentRow(updated);
  }

  async rotateAgentCredentials(params: {
    organizationId: string;
    agentId: string;
    userId: string | null;
    meta: AgentAuditMeta;
  }): Promise<AgentRotatedCredentialDto> {
    const { organizationId, agentId, userId, meta } = params;
    const existing = await this.requireAgent(organizationId, agentId);

    if (existing.status === AgentStatus.REVOKED) {
      throw new BadRequestException({
        code: ErrorCodes.AGENT_REVOKED,
        message: 'Cannot rotate credentials for a revoked agent',
      });
    }

    const rawCredential = `wt_agt_${generateBase62(44)}`;
    const keyPrefix = rawCredential.slice(0, 16);
    const credentialHash = sha256Hash(rawCredential);
    const now = new Date();

    const createdCredential = await this.prisma.$transaction(async (tx) => {
      await tx.agentCredential.updateMany({
        where: {
          agentId: existing.id,
          organizationId,
          status: AgentCredentialStatus.ACTIVE,
        },
        data: {
          status: AgentCredentialStatus.ROTATED,
          rotatedAt: now,
        },
      });

      const created = await tx.agentCredential.create({
        data: {
          organizationId,
          agentId: existing.id,
          keyPrefix,
          credentialHash,
          status: AgentCredentialStatus.ACTIVE,
        },
      });

      await this.auditService.log(
        {
          organizationId,
          userId,
          action: 'AGENT_CREDENTIAL_ROTATED',
          entity: 'Agent',
          entityId: existing.id,
          metadata: {
            hostname: existing.hostname,
            newCredentialPrefix: keyPrefix,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return created;
    });

    return {
      agentId: existing.id,
      credential: mapCredentialRow(createdCredential),
      rawCredential,
    };
  }

  async revokeAgent(params: {
    organizationId: string;
    agentId: string;
    userId: string;
    meta: AgentAuditMeta;
  }): Promise<AgentDto> {
    const { organizationId, agentId, userId, meta } = params;
    const existing = await this.requireAgent(organizationId, agentId);
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.agentCredential.updateMany({
        where: {
          agentId: existing.id,
          organizationId,
          status: { not: AgentCredentialStatus.REVOKED },
        },
        data: {
          status: AgentCredentialStatus.REVOKED,
          revokedAt: now,
        },
      });

      const revokedAgent = await tx.agent.update({
        where: { id: existing.id },
        data: {
          status: AgentStatus.REVOKED,
          revokedAt: now,
          revokedByUserId: userId,
        },
      });

      await tx.incident.updateMany({
        where: {
          agentId: existing.id,
          status: {
            in: [
              IncidentStatus.OPEN,
              IncidentStatus.TRIGGERED,
              IncidentStatus.ACKNOWLEDGED,
            ],
          },
        },
        data: {
          status: IncidentStatus.RESOLVED,
          resolvedAt: now,
          resolvedById: userId,
        },
      });

      await this.auditService.log(
        {
          organizationId,
          userId,
          action: 'AGENT_REVOKED',
          entity: 'Agent',
          entityId: existing.id,
          metadata: { hostname: existing.hostname },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return revokedAgent;
    });

    return mapAgentRow(updated);
  }
}
