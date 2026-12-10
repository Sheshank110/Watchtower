import { ConnectionOptions, Queue } from 'bullmq';
import { MONITOR_QUEUE_NAME } from '@watchtower/shared';

export interface MonitorCheckJobPayload {
  monitorId: string;
  organizationId: string;
}

export interface QueueHealthSnapshot {
  queueName: string;
  waiting: number;
  active: number;
  delayed: number;
  completed: number;
  failed: number;
  paused: boolean;
}

export function buildRedisConnectionOptions(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const dbSegment = parsed.pathname.replace('/', '').trim();
  const db = dbSegment ? Number(dbSegment) : 0;

  return {
    host: parsed.hostname || 'localhost',
    port: parsed.port ? Number(parsed.port) : 6379,
    password: parsed.password || undefined,
    username: parsed.username || undefined,
    db: Number.isFinite(db) ? db : 0,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

export function createMonitorCheckQueue(connection: ConnectionOptions): Queue<MonitorCheckJobPayload> {
  return new Queue<MonitorCheckJobPayload>(MONITOR_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 2000,
      },
    },
  });
}

export async function getMonitorQueueHealth(
  queue: Queue<MonitorCheckJobPayload>,
): Promise<QueueHealthSnapshot> {
  const [counts, paused] = await Promise.all([
    queue.getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed'),
    queue.isPaused(),
  ]);

  return {
    queueName: MONITOR_QUEUE_NAME,
    waiting: counts.waiting ?? 0,
    active: counts.active ?? 0,
    delayed: counts.delayed ?? 0,
    completed: counts.completed ?? 0,
    failed: counts.failed ?? 0,
    paused,
  };
}
