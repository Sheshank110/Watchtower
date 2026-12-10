import {
  IncidentSeverity,
  IncidentStatus,
  Monitor,
  MonitorStatus,
  Prisma,
  PrismaClient,
} from '@watchtower/database';
import { ExecutedCheckResult } from './checks/types';

export interface HealthTransitionDecision {
  nextStatus: MonitorStatus;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  statusChanged: boolean;
  shouldOpenIncident: boolean;
  shouldUpdateIncident: boolean;
  shouldResolveIncident: boolean;
}

export interface RecordedCheckOutcome {
  skipped: boolean;
  checkId?: string;
  previousStatus?: MonitorStatus;
  nextStatus?: MonitorStatus;
  incidentAction?: 'opened' | 'updated' | 'resolved' | 'none';
  incidentId?: string | null;
}

export function computeHealthTransition(
  current: Pick<
    Monitor,
    'status' | 'failureThreshold' | 'recoveryThreshold' | 'consecutiveFailures' | 'consecutiveSuccesses'
  >,
  isUp: boolean,
): HealthTransitionDecision {
  if (current.status === MonitorStatus.MAINTENANCE) {
    return {
      nextStatus: MonitorStatus.MAINTENANCE,
      consecutiveFailures: isUp ? 0 : current.consecutiveFailures + 1,
      consecutiveSuccesses: isUp ? current.consecutiveSuccesses + 1 : 0,
      statusChanged: false,
      shouldOpenIncident: false,
      shouldUpdateIncident: false,
      shouldResolveIncident: false,
    };
  }

  if (isUp) {
    const consecutiveSuccesses = current.consecutiveSuccesses + 1;
    const consecutiveFailures = 0;

    if (current.status === MonitorStatus.DOWN) {
      const recovered = consecutiveSuccesses >= current.recoveryThreshold;
      const nextStatus = recovered ? MonitorStatus.UP : MonitorStatus.DOWN;
      return {
        nextStatus,
        consecutiveFailures,
        consecutiveSuccesses,
        statusChanged: nextStatus !== current.status,
        shouldOpenIncident: false,
        shouldUpdateIncident: false,
        shouldResolveIncident: recovered,
      };
    }

    const nextStatus = MonitorStatus.UP;
    return {
      nextStatus,
      consecutiveFailures,
      consecutiveSuccesses,
      statusChanged: nextStatus !== current.status,
      shouldOpenIncident: false,
      shouldUpdateIncident: false,
      shouldResolveIncident: false,
    };
  }

  // Failed check
  const consecutiveFailures = current.consecutiveFailures + 1;
  const consecutiveSuccesses = 0;
  const thresholdReached = consecutiveFailures >= current.failureThreshold;

  const nextStatus = thresholdReached
    ? MonitorStatus.DOWN
    : current.status === MonitorStatus.PENDING || current.status === MonitorStatus.UNKNOWN
      ? current.status
      : current.status;

  const transitioningToDown = thresholdReached && current.status !== MonitorStatus.DOWN;
  const remainingDown = thresholdReached && current.status === MonitorStatus.DOWN;

  return {
    nextStatus,
    consecutiveFailures,
    consecutiveSuccesses,
    statusChanged: nextStatus !== current.status,
    shouldOpenIncident: transitioningToDown,
    shouldUpdateIncident: remainingDown,
    shouldResolveIncident: false,
  };
}

export async function recordCheckAndUpdateHealth(
  prisma: PrismaClient,
  monitorId: string,
  result: ExecutedCheckResult,
): Promise<RecordedCheckOutcome> {
  return prisma.$transaction(
    async (tx) => {
      // Lock monitor row with FOR UPDATE so concurrent checks cannot race incident transitions
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM monitors WHERE id = ${monitorId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) {
        return { skipped: true };
      }

      const monitor = await tx.monitor.findUnique({
        where: { id: monitorId },
      });

      if (!monitor || monitor.deletedAt || !monitor.enabled || monitor.isPaused) {
        return { skipped: true };
      }

      const checkRecord = await tx.monitorCheckResult.create({
        data: {
          organizationId: monitor.organizationId,
          monitorId: monitor.id,
          outcome: result.outcome,
          isUp: result.isUp,
          statusCode: result.statusCode,
          responseTimeMs: result.responseTimeMs,
          errorCode: result.errorCode,
          errorMessage: result.errorMessage,
          dnsLookupMs: result.dnsLookupMs,
          tcpConnectMs: result.tcpConnectMs,
          tlsHandshakeMs: result.tlsHandshakeMs,
          metadata: (result.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          checkedAt: result.checkedAt,
        },
      });

      if (result.sslMetadata) {
        await tx.sslCertificate.upsert({
          where: { monitorId: monitor.id },
          create: {
            monitorId: monitor.id,
            issuer: result.sslMetadata.issuer,
            subject: result.sslMetadata.subject,
            validFrom: new Date(result.sslMetadata.validFrom),
            validTo: new Date(result.sslMetadata.validTo),
            daysRemaining: result.sslMetadata.daysRemaining,
            isExpired: result.sslMetadata.isExpired,
            hostnameValid: result.sslMetadata.hostnameValid,
            serialNumber: result.sslMetadata.serialNumber,
            fingerprintSha256: result.sslMetadata.fingerprintSha256,
            lastCheckedAt: result.checkedAt,
          },
          update: {
            issuer: result.sslMetadata.issuer,
            subject: result.sslMetadata.subject,
            validFrom: new Date(result.sslMetadata.validFrom),
            validTo: new Date(result.sslMetadata.validTo),
            daysRemaining: result.sslMetadata.daysRemaining,
            isExpired: result.sslMetadata.isExpired,
            hostnameValid: result.sslMetadata.hostnameValid,
            serialNumber: result.sslMetadata.serialNumber,
            fingerprintSha256: result.sslMetadata.fingerprintSha256,
            lastCheckedAt: result.checkedAt,
          },
        });
      }

      const decision = computeHealthTransition(monitor, result.isUp);

      // Compute rolling 24h uptime and average latency concisely
      const since24h = new Date(result.checkedAt.getTime() - 24 * 60 * 60 * 1000);
      const [total24h, up24h, avgAgg] = await Promise.all([
        tx.monitorCheckResult.count({
          where: { monitorId: monitor.id, checkedAt: { gte: since24h } },
        }),
        tx.monitorCheckResult.count({
          where: { monitorId: monitor.id, checkedAt: { gte: since24h }, isUp: true },
        }),
        tx.monitorCheckResult.aggregate({
          where: { monitorId: monitor.id, checkedAt: { gte: since24h } },
          _avg: { responseTimeMs: true },
        }),
      ]);

      const uptime24h = total24h > 0 ? Number(((up24h / total24h) * 100).toFixed(2)) : 100;
      const avgLatency24h = Number((avgAgg._avg.responseTimeMs ?? result.responseTimeMs).toFixed(2));
      const nextRunAt = new Date(result.checkedAt.getTime() + monitor.intervalSeconds * 1000);

      await tx.monitor.update({
        where: { id: monitor.id },
        data: {
          status: decision.nextStatus,
          consecutiveFailures: decision.consecutiveFailures,
          consecutiveSuccesses: decision.consecutiveSuccesses,
          lastCheckedAt: result.checkedAt,
          nextRunAt,
          lastStatusChange: decision.statusChanged ? result.checkedAt : monitor.lastStatusChange,
          uptime24h,
          avgLatency24h,
        },
      });

      let incidentAction: 'opened' | 'updated' | 'resolved' | 'none' = 'none';
      let incidentId: string | null = null;

      const activeIncident = await tx.incident.findFirst({
        where: {
          monitorId: monitor.id,
          status: {
            in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED, IncidentStatus.ACKNOWLEDGED],
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const reason =
        result.errorMessage ||
        (result.statusCode ? `Unexpected HTTP status ${result.statusCode}` : 'Check failed');

      if (decision.shouldOpenIncident || decision.shouldUpdateIncident) {
        if (activeIncident) {
          await tx.incident.update({
            where: { id: activeIncident.id },
            data: {
              lastObservedAt: result.checkedAt,
              rootCauseSummary: reason,
            },
          });
          incidentAction = 'updated';
          incidentId = activeIncident.id;
        } else {
          const created = await tx.incident.create({
            data: {
              organizationId: monitor.organizationId,
              monitorId: monitor.id,
              triggerCheckId: checkRecord.id,
              title: `${monitor.name} is DOWN`,
              severity: IncidentSeverity.ERROR,
              status: IncidentStatus.OPEN,
              rootCauseSummary: reason,
              startedAt: result.checkedAt,
              lastObservedAt: result.checkedAt,
            },
          });
          await tx.incidentEvent.create({
            data: {
              incidentId: created.id,
              eventType: 'INCIDENT_OPENED',
              message: `Monitor reached failure threshold (${monitor.failureThreshold}). Reason: ${reason}`,
            },
          });
          incidentAction = 'opened';
          incidentId = created.id;
        }
      } else if (decision.shouldResolveIncident && activeIncident) {
        await tx.incident.update({
          where: { id: activeIncident.id },
          data: {
            status: IncidentStatus.RESOLVED,
            resolvedAt: result.checkedAt,
            lastObservedAt: result.checkedAt,
          },
        });
        await tx.incidentEvent.create({
          data: {
            incidentId: activeIncident.id,
            eventType: 'INCIDENT_RESOLVED',
            message: `Monitor recovered after ${monitor.recoveryThreshold} consecutive successful checks.`,
          },
        });
        incidentAction = 'resolved';
        incidentId = activeIncident.id;
      }

      return {
        skipped: false,
        checkId: checkRecord.id,
        previousStatus: monitor.status,
        nextStatus: decision.nextStatus,
        incidentAction,
        incidentId,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}
