import {
  ApplicationHealthStatus,
  IncidentSeverity,
  IncidentStatus,
  JobRunStatus,
  Prisma,
  PrismaClient,
} from '@watchtower/database';

export interface ApplicationScanSummary {
  applicationsScanned: number;
  applicationsMarkedDown: number;
  jobsScanned: number;
  jobsMarkedMissed: number;
  jobsMarkedTimedOut: number;
}

/**
 * Evaluates stale application heartbeats, missed scheduled background jobs,
 * and long-running jobs exceeding maxDurationMs, generating deduplicated incidents.
 */
export async function evaluateStaleApplicationsAndJobs(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<ApplicationScanSummary> {
  const apps = await prisma.application.findMany({
    where: {
      deletedAt: null,
      healthStatus: {
        in: [ApplicationHealthStatus.HEALTHY, ApplicationHealthStatus.DEGRADED],
      },
    },
    select: {
      id: true,
      organizationId: true,
      name: true,
      heartbeatIntervalSeconds: true,
      failureThreshold: true,
      missedHeartbeatCount: true,
      lastHeartbeatAt: true,
    },
  });

  let applicationsMarkedDown = 0;

  for (const app of apps) {
    if (!app.lastHeartbeatAt) continue;
    const graceMs =
      app.heartbeatIntervalSeconds * app.failureThreshold * 1000;
    if (now.getTime() - app.lastHeartbeatAt.getTime() <= graceMs) {
      continue;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; health_status: string }>>`
        SELECT id, health_status FROM applications WHERE id = ${app.id}::uuid FOR UPDATE
      `;
      const row = locked[0];
      if (!row || row.health_status === ApplicationHealthStatus.DOWN) {
        return false;
      }

      await tx.application.update({
        where: { id: app.id },
        data: {
          healthStatus: ApplicationHealthStatus.DOWN,
          missedHeartbeatCount: { increment: 1 },
        },
      });

      const activeIncident = await tx.incident.findFirst({
        where: {
          applicationId: app.id,
          status: {
            in: [
              IncidentStatus.OPEN,
              IncidentStatus.TRIGGERED,
              IncidentStatus.ACKNOWLEDGED,
            ],
          },
        },
      });

      const reason = `Application "${app.name}" missed heartbeats beyond ${app.heartbeatIntervalSeconds * app.failureThreshold}s threshold`;
      if (activeIncident) {
        await tx.incident.update({
          where: { id: activeIncident.id },
          data: { lastObservedAt: now, rootCauseSummary: reason },
        });
      } else {
        const inc = await tx.incident.create({
          data: {
            organizationId: app.organizationId,
            applicationId: app.id,
            title: `${app.name} application heartbeat missed`,
            severity: IncidentSeverity.ERROR,
            status: IncidentStatus.OPEN,
            rootCauseSummary: reason,
            startedAt: now,
            lastObservedAt: now,
          },
        });
        await tx.incidentEvent.create({
          data: {
            incidentId: inc.id,
            eventType: 'APPLICATION_DOWN',
            message: reason,
          },
        });
      }
      return true;
    });

    if (updated) applicationsMarkedDown += 1;
  }

  const jobs = await prisma.applicationJob.findMany({
    where: {
      OR: [
        { expectedIntervalSeconds: { not: null } },
        { status: JobRunStatus.STARTED, maxDurationMs: { not: null } },
      ],
    },
    include: {
      application: { select: { name: true, deletedAt: true } },
    },
  });

  let jobsMarkedMissed = 0;
  let jobsMarkedTimedOut = 0;

  for (const job of jobs) {
    if (job.application.deletedAt) continue;

    // 1. Check started job exceeding maxDurationMs
    if (
      job.status === JobRunStatus.STARTED &&
      job.maxDurationMs &&
      job.lastStartedAt &&
      now.getTime() - job.lastStartedAt.getTime() > job.maxDurationMs
    ) {
      await prisma.$transaction(async (tx) => {
        await tx.applicationJob.update({
          where: { id: job.id },
          data: {
            status: JobRunStatus.TIMED_OUT,
            consecutiveFailures: { increment: 1 },
            lastFailedAt: now,
          },
        });
        await tx.applicationJobExecution.create({
          data: {
            organizationId: job.organizationId,
            jobId: job.id,
            status: JobRunStatus.TIMED_OUT,
            durationMs: now.getTime() - job.lastStartedAt!.getTime(),
            errorMessage: `Job exceeded maxDurationMs (${job.maxDurationMs}ms)`,
            startedAt: job.lastStartedAt!,
            finishedAt: now,
          },
        });
      });
      jobsMarkedTimedOut += 1;
      continue;
    }

    // 2. Check missed expected schedule
    if (
      job.expectedIntervalSeconds &&
      job.status !== JobRunStatus.MISSED &&
      job.lastCompletedAt &&
      now.getTime() - job.lastCompletedAt.getTime() >
        job.expectedIntervalSeconds * 1000
    ) {
      await prisma.$transaction(async (tx) => {
        const nextFails = job.consecutiveFailures + 1;
        await tx.applicationJob.update({
          where: { id: job.id },
          data: {
            status: JobRunStatus.MISSED,
            consecutiveFailures: nextFails,
            lastFailedAt: now,
          },
        });
        await tx.applicationJobExecution.create({
          data: {
            organizationId: job.organizationId,
            jobId: job.id,
            status: JobRunStatus.MISSED,
            errorMessage: `Missed expected schedule window (${job.expectedIntervalSeconds}s)`,
            startedAt: now,
            finishedAt: now,
          },
        });

        if (nextFails >= job.failureThreshold) {
          const existingIncident = await tx.incident.findFirst({
            where: {
              applicationId: job.applicationId,
              title: `${job.application.name}: Job ${job.jobKey} failing`,
              status: {
                in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED],
              },
            },
          });

          if (!existingIncident) {
            const inc = await tx.incident.create({
              data: {
                organizationId: job.organizationId,
                applicationId: job.applicationId,
                title: `${job.application.name}: Job ${job.jobKey} failing`,
                severity: IncidentSeverity.ERROR,
                status: IncidentStatus.OPEN,
                rootCauseSummary: `Job "${job.name}" missed expected execution interval (${job.expectedIntervalSeconds}s)`,
                startedAt: now,
                lastObservedAt: now,
              },
            });
            await tx.incidentEvent.create({
              data: {
                incidentId: inc.id,
                eventType: 'JOB_MISSED',
                message: `Missed scheduled job "${job.jobKey}"`,
              },
            });
          }
        }
      });
      jobsMarkedMissed += 1;
    }
  }

  return {
    applicationsScanned: apps.length,
    applicationsMarkedDown,
    jobsScanned: jobs.length,
    jobsMarkedMissed,
    jobsMarkedTimedOut,
  };
}

export async function recordJobEventTransition(
  prisma: PrismaClient,
  params: {
    organizationId: string;
    applicationId: string;
    applicationName: string;
    jobKey: string;
    status: JobRunStatus;
    durationMs?: number | null;
    errorMessage?: string | null;
    metadata?: Record<string, unknown>;
    occurredAt: Date;
  },
) {
  return prisma.$transaction(async (tx) => {
    const job = await tx.applicationJob.upsert({
      where: {
        applicationId_jobKey: {
          applicationId: params.applicationId,
          jobKey: params.jobKey,
        },
      },
      create: {
        organizationId: params.organizationId,
        applicationId: params.applicationId,
        jobKey: params.jobKey,
        name: params.jobKey,
        category: 'background-job',
        status: params.status,
      },
      update: {},
    });

    const isTimeout =
      params.status === JobRunStatus.COMPLETED &&
      job.maxDurationMs !== null &&
      params.durationMs !== undefined &&
      params.durationMs !== null &&
      params.durationMs > job.maxDurationMs;

    const effectiveStatus = isTimeout ? JobRunStatus.TIMED_OUT : params.status;
    const effectiveError = isTimeout
      ? `Job duration ${params.durationMs}ms exceeded maxDurationMs (${job.maxDurationMs}ms)`
      : (params.errorMessage ?? null);

    const execution = await tx.applicationJobExecution.create({
      data: {
        organizationId: params.organizationId,
        jobId: job.id,
        status: effectiveStatus,
        durationMs: params.durationMs ?? null,
        errorMessage: effectiveError,
        metadataJson: (params.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        startedAt: params.occurredAt,
        finishedAt:
          params.status === JobRunStatus.STARTED ? null : params.occurredAt,
      },
    });

    const isFailure =
      effectiveStatus === JobRunStatus.FAILED ||
      effectiveStatus === JobRunStatus.TIMED_OUT;
    const nextConsecutiveFailures = isFailure
      ? job.consecutiveFailures + 1
      : effectiveStatus === JobRunStatus.COMPLETED
        ? 0
        : job.consecutiveFailures;

    const updatedJob = await tx.applicationJob.update({
      where: { id: job.id },
      data: {
        status: effectiveStatus,
        consecutiveFailures: nextConsecutiveFailures,
        ...(params.status === JobRunStatus.STARTED
          ? { lastStartedAt: params.occurredAt }
          : {}),
        ...(effectiveStatus === JobRunStatus.COMPLETED
          ? {
              lastCompletedAt: params.occurredAt,
              lastDurationMs: params.durationMs ?? null,
            }
          : {}),
        ...(isFailure
          ? {
              lastFailedAt: params.occurredAt,
              lastDurationMs: params.durationMs ?? null,
            }
          : {}),
      },
    });

    const incidentTitle = `${params.applicationName}: Job ${job.jobKey} failing`;
    if (isFailure && nextConsecutiveFailures >= job.failureThreshold) {
      const openIncident = await tx.incident.findFirst({
        where: {
          applicationId: params.applicationId,
          title: incidentTitle,
          status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
        },
      });
      if (openIncident) {
        await tx.incident.update({
          where: { id: openIncident.id },
          data: {
            lastObservedAt: params.occurredAt,
            rootCauseSummary: effectiveError || `Job "${job.jobKey}" failed`,
          },
        });
      } else {
        const inc = await tx.incident.create({
          data: {
            organizationId: params.organizationId,
            applicationId: params.applicationId,
            title: incidentTitle,
            severity: IncidentSeverity.ERROR,
            status: IncidentStatus.OPEN,
            rootCauseSummary: effectiveError || `Job "${job.jobKey}" failed`,
            startedAt: params.occurredAt,
            lastObservedAt: params.occurredAt,
          },
        });
        await tx.incidentEvent.create({
          data: {
            incidentId: inc.id,
            eventType: 'JOB_FAILED',
            message: effectiveError || `Job "${job.jobKey}" reached failure threshold`,
          },
        });
      }
    } else if (effectiveStatus === JobRunStatus.COMPLETED) {
      const openIncident = await tx.incident.findFirst({
        where: {
          applicationId: params.applicationId,
          title: incidentTitle,
          status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
        },
      });
      if (openIncident) {
        await tx.incident.update({
          where: { id: openIncident.id },
          data: {
            status: IncidentStatus.RESOLVED,
            resolvedAt: params.occurredAt,
            lastObservedAt: params.occurredAt,
          },
        });
        await tx.incidentEvent.create({
          data: {
            incidentId: openIncident.id,
            eventType: 'JOB_RECOVERED',
            message: `Job "${job.jobKey}" completed successfully`,
          },
        });
      }
    }

    return { job: updatedJob, execution };
  });
}
