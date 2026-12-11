import { PrismaClient } from '@watchtower/database';
import {
  persistAgentTelemetrySample,
  PersistAgentTelemetryInput,
  PersistTelemetryResult,
} from '@watchtower/monitoring';
import { ProcessorStats, StructuredWorkerLogger } from './monitor-check.processor';

export async function processAgentTelemetryJob(
  prisma: PrismaClient,
  payload: PersistAgentTelemetryInput,
  logger: StructuredWorkerLogger,
  stats?: ProcessorStats,
): Promise<PersistTelemetryResult> {
  const result = await persistAgentTelemetrySample(prisma, payload);

  if (stats) {
    if (result.skipped) {
      stats.jobsSkipped += 1;
    } else {
      stats.jobsProcessed += 1;
      stats.lastProcessedAt = new Date().toISOString();
    }
  }

  logger.info('agent_telemetry_processed', {
    agentId: payload.agentId,
    organizationId: payload.organizationId,
    deduplicated: result.deduplicated,
    skipped: result.skipped,
    metricId: result.metricId ?? undefined,
  });

  return result;
}
