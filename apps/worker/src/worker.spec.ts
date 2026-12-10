import { MonitorType } from '@watchtower/shared';
import { MonitorStatus, PrismaClient } from '@watchtower/database';
import { processMonitorCheckJob, ProcessorStats } from './processors/monitor-check.processor';
import {
  getMonitorSchedulerId,
  reconcileMonitorSchedules,
  registerOrUpdateMonitorSchedule,
  SchedulerQueueLike,
} from './schedulers/monitor-scheduler.service';

describe('Worker Scheduler & Processor', () => {
  function createInMemorySchedulerQueue() {
    const schedulers = new Map<string, { id: string; key: string; every?: number }>();

    const queue: SchedulerQueueLike = {
      async upsertJobScheduler(id, repeatOpts) {
        schedulers.set(id, { id, key: id, every: repeatOpts.every });
        return {} as never;
      },
      async removeJobScheduler(id) {
        return schedulers.delete(id);
      },
      async getJobSchedulers() {
        return Array.from(schedulers.values()) as never;
      },
    };

    return { queue, schedulers };
  }

  it('registers, updates without duplicating, pauses, and reconciles worker restart state', async () => {
    const { queue, schedulers } = createInMemorySchedulerQueue();

    const activeA = {
      id: '11111111-1111-1111-1111-111111111111',
      organizationId: 'org-1',
      intervalSeconds: 60,
      enabled: true,
      isPaused: false,
      deletedAt: null,
    };

    // Repeated registrations remain idempotent with stable key
    await registerOrUpdateMonitorSchedule(queue, activeA);
    await registerOrUpdateMonitorSchedule(queue, { ...activeA, intervalSeconds: 120 });
    expect(schedulers.size).toBe(1);
    expect(schedulers.get(getMonitorSchedulerId(activeA.id))?.every).toBe(120000);

    // Inject an orphan scheduler belonging to a paused/deleted monitor
    schedulers.set('monitor:22222222-2222-2222-2222-222222222222', {
      id: 'monitor:22222222-2222-2222-2222-222222222222',
      key: 'monitor:22222222-2222-2222-2222-222222222222',
      every: 60000,
    });

    const mockPrisma = {
      monitor: {
        findMany: jest.fn().mockResolvedValue([activeA]),
      },
    } as unknown as PrismaClient;

    const summary = await reconcileMonitorSchedules(mockPrisma, queue);
    expect(summary).toEqual({ activeScheduled: 1, orphansRemoved: 1 });
    expect(schedulers.has('monitor:22222222-2222-2222-2222-222222222222')).toBe(false);
    expect(schedulers.has(getMonitorSchedulerId(activeA.id))).toBe(true);
  });

  it('skips paused monitors cleanly during job processing', async () => {
    const mockPrisma = {
      monitor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'mon-paused',
          organizationId: 'org-1',
          type: MonitorType.HTTPS,
          status: MonitorStatus.PAUSED,
          enabled: false,
          isPaused: true,
          deletedAt: null,
        }),
      },
    } as unknown as PrismaClient;

    const logs: Array<{ event: string }> = [];
    const stats: ProcessorStats = {
      jobsProcessed: 0,
      jobsSkipped: 0,
      jobsErrored: 0,
      lastProcessedAt: null,
    };

    const result = await processMonitorCheckJob(
      mockPrisma,
      { ALLOW_PRIVATE_NETWORK_TARGETS: false, MAX_HTTP_RESPONSE_BYTES: 1048576 },
      { monitorId: 'mon-paused', organizationId: 'org-1' },
      {
        info: (event) => logs.push({ event }),
        warn: () => undefined,
        error: () => undefined,
      },
      stats,
    );

    expect(result).toEqual({ skipped: true });
    expect(stats.jobsSkipped).toBe(1);
    expect(logs[0]?.event).toBe('monitor_check_skipped');
  });
});
