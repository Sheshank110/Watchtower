import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PersistAgentTelemetryInput } from '@watchtower/monitoring';
import {
  AGENT_QUEUE_NAME,
  AGENT_TELEMETRY_JOB_NAME,
} from '@watchtower/shared';
import { Queue } from 'bullmq';
import { AppConfigService } from '../config/app-config.service';
import { RedisService } from '../redis/redis.service';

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
export class AgentTelemetryQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgentTelemetryQueueService.name);
  private queue: Queue<PersistAgentTelemetryInput> | null = null;

  constructor(
    private readonly config: AppConfigService,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    const ping = await this.redis.ping();
    if (ping.status !== 'up') {
      this.logger.warn(
        'Redis unavailable; agent telemetry will persist directly without BullMQ buffering.',
      );
      return;
    }

    try {
      this.queue = new Queue<PersistAgentTelemetryInput>(AGENT_QUEUE_NAME, {
        connection: parseRedisConnection(this.config.redisUrl),
      });
      this.queue.on('error', (err) => {
        this.logger.warn(`BullMQ agent queue error: ${err.message}`);
      });
      await this.queue.waitUntilReady();
      this.logger.log(`Connected BullMQ telemetry queue "${AGENT_QUEUE_NAME}"`);
    } catch (error) {
      this.logger.warn(
        `Agent telemetry queue init deferred: ${(error as Error).message}`,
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

  setQueueForTesting(queue: Queue<PersistAgentTelemetryInput> | null): void {
    this.queue = queue;
  }

  async enqueueTelemetry(payload: PersistAgentTelemetryInput): Promise<boolean> {
    if (!this.queue) {
      return false;
    }

    try {
      await this.queue.add(AGENT_TELEMETRY_JOB_NAME, payload, {
        jobId: `${payload.agentId}:${payload.idempotencyKey}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `BullMQ telemetry enqueue failed; falling back to synchronous persistence: ${(error as Error).message}`,
      );
      return false;
    }
  }
}
