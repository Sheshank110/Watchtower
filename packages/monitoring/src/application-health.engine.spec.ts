import {
  ApplicationHealthStatus,
  IncidentStatus,
  JobRunStatus,
  PrismaClient,
} from '@watchtower/database';
import {
  evaluateStaleApplicationsAndJobs,
  recordJobEventTransition,
} from './application-health.engine';

describe('Application & Background Job Health Engine', () => {
  it('marks stale applications DOWN and creates a single deduplicated incident when heartbeat grace period is exceeded', async () => {
    const now = new Date('2026-12-12T00:05:00.000Z');
    const staleBeat = new Date('2026-12-12T00:00:00.000Z'); // 300s ago

    const mockTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: 'app-1', health_status: ApplicationHealthStatus.HEALTHY }]),
      application: {
        update: jest.fn(),
      },
      incident: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'inc-app-1' }),
      },
      incidentEvent: {
        create: jest.fn(),
      },
    };

    const mockPrisma = {
      application: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'app-1',
            organizationId: 'org-1',
            name: 'orders-service',
            heartbeatIntervalSeconds: 60,
            failureThreshold: 3, // 180s grace
            missedHeartbeatCount: 0,
            lastHeartbeatAt: staleBeat,
          },
        ]),
      },
      applicationJob: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaClient;

    const summary = await evaluateStaleApplicationsAndJobs(mockPrisma, now);

    expect(summary.applicationsScanned).toBe(1);
    expect(summary.applicationsMarkedDown).toBe(1);
    expect(mockTx.application.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ healthStatus: ApplicationHealthStatus.DOWN }),
      }),
    );
    expect(mockTx.incident.create).toHaveBeenCalledTimes(1);
  });

  it('flags COMPLETED job exceeding maxDurationMs as TIMED_OUT, opens incident on threshold, and resolves on recovery', async () => {
    let storedJob = {
      id: 'job-1',
      organizationId: 'org-1',
      applicationId: 'app-1',
      jobKey: 'nightly-billing',
      maxDurationMs: 5000,
      failureThreshold: 1,
      consecutiveFailures: 0,
      status: JobRunStatus.STARTED,
    };
    let openIncident: { id: string } | null = null;

    const mockTx = {
      applicationJob: {
        upsert: jest.fn().mockImplementation(async () => storedJob),
        update: jest.fn().mockImplementation(async ({ data }) => {
          storedJob = { ...storedJob, ...data };
          return storedJob;
        }),
      },
      applicationJobExecution: {
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'exec-1', ...data })),
      },
      incident: {
        findFirst: jest.fn().mockImplementation(async () => openIncident),
        create: jest.fn().mockImplementation(async ({ data }) => {
          openIncident = { id: 'inc-job-1', ...data };
          return openIncident;
        }),
        update: jest.fn().mockImplementation(async ({ data }) => {
          if (data.status === IncidentStatus.RESOLVED) openIncident = null;
          return { id: 'inc-job-1', ...data };
        }),
      },
      incidentEvent: {
        create: jest.fn(),
      },
    };

    const mockPrisma = {
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaClient;

    // Slow execution triggers TIMED_OUT + Incident
    const slowRun = await recordJobEventTransition(mockPrisma, {
      organizationId: 'org-1',
      applicationId: 'app-1',
      applicationName: 'billing-worker',
      jobKey: 'nightly-billing',
      status: JobRunStatus.COMPLETED,
      durationMs: 12000,
      occurredAt: new Date(),
    });

    expect(slowRun.job.status).toBe(JobRunStatus.TIMED_OUT);
    expect(slowRun.job.consecutiveFailures).toBe(1);
    expect(mockTx.incident.create).toHaveBeenCalledTimes(1);

    // Fast execution resets consecutive failures and resolves incident
    const fastRun = await recordJobEventTransition(mockPrisma, {
      organizationId: 'org-1',
      applicationId: 'app-1',
      applicationName: 'billing-worker',
      jobKey: 'nightly-billing',
      status: JobRunStatus.COMPLETED,
      durationMs: 900,
      occurredAt: new Date(),
    });

    expect(fastRun.job.status).toBe(JobRunStatus.COMPLETED);
    expect(fastRun.job.consecutiveFailures).toBe(0);
    expect(openIncident).toBeNull();
  });
});
