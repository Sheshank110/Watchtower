import { PrismaClient } from '@watchtower/database';
import {
  executeMonitorCheck,
  MonitorExecutionInput,
  recordCheckAndUpdateHealth,
  RecordedCheckOutcome,
  sanitizeTargetForLogs,
} from '@watchtower/monitoring';
import { DnsRecordType, MonitorType } from '@watchtower/shared';
import { EnvConfig } from '@watchtower/validators';
import { MonitorCheckJobPayload } from '../queues/monitor-queue';

export interface StructuredWorkerLogger {
  info: (event: string, data: Record<string, unknown>) => void;
  warn: (event: string, data: Record<string, unknown>) => void;
  error: (event: string, data: Record<string, unknown>) => void;
}

export interface ProcessorStats {
  jobsProcessed: number;
  jobsSkipped: number;
  jobsErrored: number;
  lastProcessedAt: string | null;
}

export async function processMonitorCheckJob(
  prisma: PrismaClient,
  config: Pick<
    EnvConfig,
    'ALLOW_PRIVATE_NETWORK_TARGETS' | 'MAX_HTTP_RESPONSE_BYTES'
  >,
  payload: MonitorCheckJobPayload,
  logger: StructuredWorkerLogger,
  stats?: ProcessorStats,
): Promise<RecordedCheckOutcome> {
  const monitor = await prisma.monitor.findUnique({
    where: { id: payload.monitorId },
  });

  if (!monitor || monitor.deletedAt || !monitor.enabled || monitor.isPaused) {
    if (stats) {
      stats.jobsSkipped += 1;
    }
    logger.info('monitor_check_skipped', {
      monitorId: payload.monitorId,
      organizationId: payload.organizationId,
      reason: !monitor
        ? 'not_found'
        : monitor.deletedAt
          ? 'deleted'
          : monitor.isPaused
            ? 'paused'
            : 'disabled',
    });
    return { skipped: true };
  }

  const executionInput: MonitorExecutionInput = {
    monitorId: monitor.id,
    type: monitor.type as MonitorType,
    target: monitor.target,
    port: monitor.port,
    timeoutMs: monitor.timeoutMs,
    expectedStatusCodes: monitor.expectedStatusCodes,
    followRedirects: monitor.followRedirects,
    dnsRecordType: (monitor.dnsRecordType as DnsRecordType | null) ?? undefined,
    expectedDnsValues: monitor.expectedDnsValues,
    sslExpiryWarningDays: monitor.sslExpiryWarningDays,
    maxHttpResponseBytes: config.MAX_HTTP_RESPONSE_BYTES,
    allowPrivateNetworkTargets: config.ALLOW_PRIVATE_NETWORK_TARGETS,
  };

  // executeMonitorCheck captures target/network/TLS/DNS timeouts & failures inside result
  // so target unavailability never triggers spurious BullMQ retries.
  const checkResult = await executeMonitorCheck(executionInput);
  const outcome = await recordCheckAndUpdateHealth(prisma, monitor.id, checkResult);

  if (stats) {
    stats.jobsProcessed += 1;
    stats.lastProcessedAt = new Date().toISOString();
  }

  logger.info('monitor_check_completed', {
    monitorId: monitor.id,
    organizationId: monitor.organizationId,
    type: monitor.type,
    target: sanitizeTargetForLogs(monitor.target),
    checkOutcome: checkResult.outcome,
    isUp: checkResult.isUp,
    responseTimeMs: checkResult.responseTimeMs,
    statusCode: checkResult.statusCode,
    previousStatus: outcome.previousStatus,
    nextStatus: outcome.nextStatus,
    incidentAction: outcome.incidentAction,
    incidentId: outcome.incidentId ?? undefined,
  });

  return outcome;
}
