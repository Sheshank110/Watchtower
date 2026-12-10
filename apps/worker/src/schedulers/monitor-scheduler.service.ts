import { JobSchedulerJson, Queue, RepeatOptions } from 'bullmq';
import { PrismaClient } from '@watchtower/database';
import { MONITOR_CHECK_JOB_NAME } from '@watchtower/shared';
import { MonitorCheckJobPayload } from '../queues/monitor-queue';

export type SchedulerQueueLike = Pick<
  Queue<MonitorCheckJobPayload>,
  'upsertJobScheduler' | 'removeJobScheduler' | 'getJobSchedulers'
>;

export interface SchedulableMonitorRecord {
  id: string;
  organizationId: string;
  intervalSeconds: number;
  enabled: boolean;
  isPaused: boolean;
  deletedAt: Date | null;
}

export function getMonitorSchedulerId(monitorId: string): string {
  return `monitor:${monitorId}`;
}

export async function registerOrUpdateMonitorSchedule(
  queue: SchedulerQueueLike,
  monitor: SchedulableMonitorRecord,
): Promise<boolean> {
  const schedulerId = getMonitorSchedulerId(monitor.id);

  if (monitor.deletedAt || !monitor.enabled || monitor.isPaused) {
    await queue.removeJobScheduler(schedulerId);
    return false;
  }

  const repeatOpts: Omit<RepeatOptions, 'key'> = {
    every: monitor.intervalSeconds * 1000,
    immediately: false,
  };

  await queue.upsertJobScheduler(schedulerId, repeatOpts, {
    name: MONITOR_CHECK_JOB_NAME,
    data: {
      monitorId: monitor.id,
      organizationId: monitor.organizationId,
    },
    opts: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  });

  return true;
}

export async function removeMonitorSchedule(
  queue: SchedulerQueueLike,
  monitorId: string,
): Promise<boolean> {
  return queue.removeJobScheduler(getMonitorSchedulerId(monitorId));
}

export interface ReconciliationSummary {
  activeScheduled: number;
  orphansRemoved: number;
}

/**
 * Reconciles BullMQ repeatable schedulers with PostgreSQL state on worker startup
 * and periodically during runtime so restarts or missed Redis writes recover automatically
 * without creating duplicate schedules.
 */
export async function reconcileMonitorSchedules(
  prisma: PrismaClient,
  queue: SchedulerQueueLike,
): Promise<ReconciliationSummary> {
  const activeMonitors = await prisma.monitor.findMany({
    where: {
      enabled: true,
      isPaused: false,
      deletedAt: null,
    },
    select: {
      id: true,
      organizationId: true,
      intervalSeconds: true,
      enabled: true,
      isPaused: true,
      deletedAt: true,
    },
  });

  const activeSchedulerMap = new Map<string, SchedulableMonitorRecord>();
  for (const m of activeMonitors) {
    activeSchedulerMap.set(getMonitorSchedulerId(m.id), m);
  }

  const existingSchedulers: JobSchedulerJson<MonitorCheckJobPayload>[] =
    await queue.getJobSchedulers();

  let orphansRemoved = 0;
  for (const scheduler of existingSchedulers) {
    const id = scheduler.id ?? scheduler.key;
    if (id && id.startsWith('monitor:') && !activeSchedulerMap.has(id)) {
      await queue.removeJobScheduler(id);
      orphansRemoved += 1;
    }
  }

  for (const monitor of activeMonitors) {
    await registerOrUpdateMonitorSchedule(queue, monitor);
  }

  return {
    activeScheduled: activeMonitors.length,
    orphansRemoved,
  };
}
