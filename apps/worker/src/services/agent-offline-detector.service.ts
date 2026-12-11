import { PrismaClient } from '@watchtower/database';
import {
  detectAndMarkOfflineAgents,
  OfflineScanSummary,
} from '@watchtower/monitoring';
import { StructuredWorkerLogger } from '../processors/monitor-check.processor';

export async function runAgentOfflineDetectionCycle(
  prisma: PrismaClient,
  logger: StructuredWorkerLogger,
  now: Date = new Date(),
): Promise<OfflineScanSummary> {
  const summary = await detectAndMarkOfflineAgents(prisma, now);
  if (summary.markedOffline > 0 || summary.incidentsCreated > 0) {
    logger.warn('agent_offline_detection_triggered', { ...summary });
  }
  return summary;
}
