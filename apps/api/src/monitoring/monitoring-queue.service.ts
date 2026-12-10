import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Monitor } from '@watchtower/database';
import {
  MONITOR_CHECK_JOB_NAME,
  MONITOR_QUEUE_NAME,
} from '@watchtower/shared';
import { Queue } from 'bullmq';
import { AppConfigService } from '../config/app-config.service';
import { RedisService } from '../redis/redis.service';

export interface MonitorJobData {
  monitorId: string;
  organizationId: string;
}

export interface MonitoringQueueHealth {
  connected: boolean;
  queueName: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  scheduledCount: number;
}

function parseRedisConnection(redisUrl: string) {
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
    lazyConnect: true,
    retryStrategy: () => null,
  };
}

@Injectable()
export class MonitoringQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MonitoringQueueService.name);
  private queue: Queue<MonitorJobData> | null = null;

  constructor(
    private readonly config: AppConfigService,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    const ping = await this.redis.ping();
    if (ping.status !== 'up') {
      this.logger.warn(
        'Redis is unavailable; BullMQ scheduler synchronization is deferred until worker reconciliation.',
      );
      return;
    }

    try {
      this.queue = new Queue<MonitorJobData>(MONITOR_QUEUE_NAME, {
        connection: parseRedisConnection(this.config.redisUrl),
      });
      this.queue.on('error', (err) => {
        this.logger.warn(`BullMQ queue error: ${err.message}`);
      });
      await this.queue.waitUntilReady();
      this.logger.log(`Connected BullMQ producer queue "${MONITOR_QUEUE_NAME}"`);
    } catch (error) {
      this.logger.warn(
        `BullMQ queue init failed cleanly: ${(error as Error).message}`,
      );
      this.queue = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.queue) {
      await this.queue.close();
      this.queue = null;
    }
  }

  /**
   * Exposed primarily for testing queue interactions without a live Redis daemon.
   */
  setQueueForTesting(queue: Queue<MonitorJobData> | null): void {
    this.queue = queue;
  }

  private getSchedulerId(monitorId: string): string {
    return `monitor:${monitorId}`;
  }

  async syncMonitorSchedule(
    monitor: Pick<
      Monitor,
      'id' | 'organizationId' | 'intervalSeconds' | 'enabled' | 'isPaused' | 'deletedAt'
    >,
  ): Promise<boolean> {
    if (!this.queue) {
      return false;
    }

    const schedulerId = this.getSchedulerId(monitor.id);
    if (monitor.deletedAt || !monitor.enabled || monitor.isPaused) {
      await this.removeMonitorSchedule(monitor.id);
      return false;
    }

    try {
      await this.queue.upsertJobScheduler(
        schedulerId,
        {
          every: monitor.intervalSeconds * 1000,
          immediately: false,
        },
        {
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
        },
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `Failed to sync BullMQ scheduler for monitor ${monitor.id}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  async removeMonitorSchedule(monitorId: string): Promise<boolean> {
    if (!this.queue) {
      return false;
    }

    try {
      return await this.queue.removeJobScheduler(this.getSchedulerId(monitorId));
    } catch (error) {
      this.logger.warn(
        `Failed to remove BullMQ scheduler for monitor ${monitorId}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  async getQueueHealth(): Promise<MonitoringQueueHealth> {
    if (!this.queue) {
      return {
        connected: false,
        queueName: MONITOR_QUEUE_NAME,
        waiting: 0,
        active: 0,
        delayed: 0,
        failed: 0,
        scheduledCount: 0,
      };
    }

    try {
      const [counts, scheduledCount] = await Promise.all([
        this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed'),
        this.queue.getJobSchedulersCount(),
      ]);
      return {
        connected: true,
        queueName: MONITOR_QUEUE_NAME,
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        delayed: counts.delayed ?? 0,
        failed: counts.failed ?? 0,
        scheduledCount,
      };
    } catch {
      return {
        connected: false,
        queueName: MONITOR_QUEUE_NAME,
        waiting: 0,
        active: 0,
        delayed: 0,
        failed: 0,
        scheduledCount: 0,
      };
    }
  }
}
