import {
  AgentStatus,
  IncidentSeverity,
  IncidentStatus,
  Prisma,
  PrismaClient,
} from '@watchtower/database';

export interface AgentTelemetryDiskInput {
  mount: string;
  filesystem?: string | null;
  totalBytes: string;
  usedBytes: string;
  availableBytes: string;
  utilizationPercent: number;
  supported?: boolean;
  unsupportedReason?: string | null;
}

export interface AgentTelemetryNetworkInput {
  interfaceName: string;
  operState: string;
  rxBytesTotal: string;
  txBytesTotal: string;
  rxBytesPerSec: number | null;
  txBytesPerSec: number | null;
  rxPackets?: string | null;
  txPackets?: string | null;
  errors?: number | null;
  dropped?: number | null;
  counterResetDetected?: boolean;
}

export interface AgentTelemetryProcessInput {
  pid: number;
  name: string;
  cpuPercent: number | null;
  memoryPercent: number | null;
  memoryBytes: string | null;
  state: string;
}

export interface AgentTelemetryServiceInput {
  name: string;
  displayName?: string | null;
  status: string;
  activeState?: string | null;
  supported?: boolean;
  unsupportedReason?: string | null;
}

export interface PersistAgentTelemetryInput {
  agentId: string;
  organizationId: string;
  idempotencyKey: string;
  timestamp: string;
  metrics: {
    cpu: {
      usagePercent: number | null;
      logicalCores: number;
      physicalCores: number | null;
      loadAvg1m: number | null;
      loadAvg5m: number | null;
      loadAvg15m: number | null;
      supported?: boolean;
      unsupportedReason?: string | null;
    };
    memory: {
      totalBytes: string;
      usedBytes: string;
      availableBytes: string;
      utilizationPercent: number;
      swapTotalBytes?: string | null;
      swapUsedBytes?: string | null;
      supported?: boolean;
    };
    disks: AgentTelemetryDiskInput[];
    networks: AgentTelemetryNetworkInput[];
    processes: AgentTelemetryProcessInput[];
    services: AgentTelemetryServiceInput[];
    capabilities?: Record<string, unknown> | null;
  };
}

export interface PersistTelemetryResult {
  deduplicated: boolean;
  metricId: string | null;
  skipped: boolean;
}

/**
 * Atomically persists an agent metric batch, refreshes process/service state,
 * and enforces idempotent deduplication via (agent_id, idempotency_key).
 */
export async function persistAgentTelemetrySample(
  prisma: PrismaClient,
  payload: PersistAgentTelemetryInput,
): Promise<PersistTelemetryResult> {
  const collectedAt = new Date(payload.timestamp);

  return prisma.$transaction(async (tx) => {
    const agent = await tx.agent.findUnique({
      where: { id: payload.agentId },
      select: {
        id: true,
        organizationId: true,
        status: true,
        deletedAt: true,
      },
    });

    if (
      !agent ||
      agent.deletedAt ||
      agent.status === AgentStatus.REVOKED ||
      agent.organizationId !== payload.organizationId
    ) {
      return { deduplicated: false, metricId: null, skipped: true };
    }

    const existingDuplicate = await tx.agentMetric.findFirst({
      where: {
        agentId: payload.agentId,
        idempotencyKey: payload.idempotencyKey,
      },
      select: { id: true },
    });

    if (existingDuplicate) {
      return {
        deduplicated: true,
        metricId: existingDuplicate.id,
        skipped: false,
      };
    }

    const metric = await tx.agentMetric.create({
      data: {
        organizationId: agent.organizationId,
        agentId: agent.id,
        idempotencyKey: payload.idempotencyKey,
        cpuUsagePercent: payload.metrics.cpu.usagePercent,
        cpuLogicalCores: payload.metrics.cpu.logicalCores,
        cpuPhysicalCores: payload.metrics.cpu.physicalCores,
        memoryTotalBytes: BigInt(payload.metrics.memory.totalBytes),
        memoryUsedBytes: BigInt(payload.metrics.memory.usedBytes),
        memoryFreeBytes: BigInt(payload.metrics.memory.availableBytes),
        memoryUsagePercent: payload.metrics.memory.utilizationPercent,
        swapTotalBytes: payload.metrics.memory.swapTotalBytes
          ? BigInt(payload.metrics.memory.swapTotalBytes)
          : null,
        swapUsedBytes: payload.metrics.memory.swapUsedBytes
          ? BigInt(payload.metrics.memory.swapUsedBytes)
          : null,
        diskUsageJson: payload.metrics.disks as unknown as Prisma.InputJsonValue,
        networkIoJson: payload.metrics.networks as unknown as Prisma.InputJsonValue,
        capabilitiesJson: (payload.metrics.capabilities ??
          undefined) as Prisma.InputJsonValue | undefined,
        loadAvg1m: payload.metrics.cpu.loadAvg1m,
        loadAvg5m: payload.metrics.cpu.loadAvg5m,
        loadAvg15m: payload.metrics.cpu.loadAvg15m,
        collectedAt,
      },
    });

    // Replace latest monitored process snapshot cleanly to avoid unbounded cardinality growth
    await tx.serverProcess.deleteMany({
      where: { agentId: agent.id },
    });

    if (payload.metrics.processes.length > 0) {
      await tx.serverProcess.createMany({
        data: payload.metrics.processes.map((proc) => ({
          agentId: agent.id,
          pid: proc.pid,
          name: proc.name,
          cpuPercent: proc.cpuPercent,
          memoryPercent: proc.memoryPercent,
          memoryBytes: proc.memoryBytes ? BigInt(proc.memoryBytes) : null,
          state: proc.state,
          user: 'redacted',
          createdAt: collectedAt,
        })),
      });
    }

    for (const svc of payload.metrics.services) {
      await tx.serverService.upsert({
        where: {
          agentId_name: {
            agentId: agent.id,
            name: svc.name,
          },
        },
        create: {
          agentId: agent.id,
          name: svc.name,
          displayName: svc.displayName ?? null,
          status: svc.status,
          activeState: svc.activeState ?? null,
          supported: svc.supported ?? true,
          unsupportedReason: svc.unsupportedReason ?? null,
          isMonitored: true,
        },
        update: {
          displayName: svc.displayName ?? null,
          status: svc.status,
          activeState: svc.activeState ?? null,
          supported: svc.supported ?? true,
          unsupportedReason: svc.unsupportedReason ?? null,
        },
      });
    }

    await tx.agent.update({
      where: { id: agent.id },
      data: {
        lastSuccessfulCommunicationAt: new Date(),
      },
    });

    return {
      deduplicated: false,
      metricId: metric.id,
      skipped: false,
    };
  });
}

export interface OfflineScanSummary {
  scanned: number;
  markedOffline: number;
  incidentsCreated: number;
}

/**
 * Evaluates all ONLINE/DEGRADED agents against their heartbeat interval * missedHeartbeatThreshold.
 * Transitions stale agents to OFFLINE atomically and prevents duplicate offline incidents.
 */
export async function detectAndMarkOfflineAgents(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<OfflineScanSummary> {
  const candidates = await prisma.agent.findMany({
    where: {
      deletedAt: null,
      status: { in: [AgentStatus.ONLINE, AgentStatus.DEGRADED] },
    },
    select: {
      id: true,
      organizationId: true,
      hostname: true,
      heartbeatIntervalSeconds: true,
      missedHeartbeatThreshold: true,
      lastHeartbeatAt: true,
    },
  });

  let markedOffline = 0;
  let incidentsCreated = 0;

  for (const candidate of candidates) {
    if (!candidate.lastHeartbeatAt) continue;

    const thresholdMs =
      candidate.heartbeatIntervalSeconds * candidate.missedHeartbeatThreshold * 1000;
    const staleBefore = now.getTime() - thresholdMs;

    if (candidate.lastHeartbeatAt.getTime() >= staleBefore) {
      continue;
    }

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string; status: string; last_heartbeat_at: Date | null }>
      >`
        SELECT id, status, last_heartbeat_at
        FROM agents
        WHERE id = ${candidate.id}::uuid
        FOR UPDATE
      `;

      const row = locked[0];
      if (
        !row ||
        !row.last_heartbeat_at ||
        row.last_heartbeat_at.getTime() >= staleBefore ||
        row.status === AgentStatus.OFFLINE ||
        row.status === AgentStatus.REVOKED
      ) {
        return { marked: false, openedIncident: false };
      }

      await tx.agent.update({
        where: { id: candidate.id },
        data: { status: AgentStatus.OFFLINE },
      });

      const activeIncident = await tx.incident.findFirst({
        where: {
          agentId: candidate.id,
          status: {
            in: [
              IncidentStatus.OPEN,
              IncidentStatus.TRIGGERED,
              IncidentStatus.ACKNOWLEDGED,
            ],
          },
        },
      });

      if (activeIncident) {
        await tx.incident.update({
          where: { id: activeIncident.id },
          data: { lastObservedAt: now },
        });
        return { marked: true, openedIncident: false };
      }

      const reason = `Agent missed ${candidate.missedHeartbeatThreshold} consecutive heartbeats (interval: ${candidate.heartbeatIntervalSeconds}s)`;
      const incident = await tx.incident.create({
        data: {
          organizationId: candidate.organizationId,
          agentId: candidate.id,
          title: `${candidate.hostname} agent is OFFLINE`,
          severity: IncidentSeverity.ERROR,
          status: IncidentStatus.OPEN,
          rootCauseSummary: reason,
          startedAt: now,
          lastObservedAt: now,
        },
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: incident.id,
          eventType: 'AGENT_OFFLINE',
          message: reason,
        },
      });

      return { marked: true, openedIncident: true };
    });

    if (result.marked) markedOffline += 1;
    if (result.openedIncident) incidentsCreated += 1;
  }

  return {
    scanned: candidates.length,
    markedOffline,
    incidentsCreated,
  };
}
