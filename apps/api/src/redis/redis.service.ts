import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfigService } from '../config/app-config.service';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;

  constructor(private readonly config: AppConfigService) {}

  async onModuleInit() {
    try {
      this.client = new Redis(this.config.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => {
          if (times > 3) {
            return null; // Stop reconnecting after 3 tries in local development
          }
          return Math.min(times * 200, 1000);
        },
      });

      this.client.on('error', (err) => {
        this.logger.warn(`Redis client error: ${err.message}`);
      });

      await this.client.connect();
      this.logger.log('Successfully connected to Redis instance');
    } catch (error) {
      this.logger.warn(
        `Redis connection deferred or failed: ${(error as Error).message}`,
      );
    }
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.quit();
      this.logger.log('Disconnected from Redis instance');
    }
  }

  getClient(): Redis | null {
    return this.client;
  }

  async ping(): Promise<{
    status: 'up' | 'down';
    latencyMs?: number;
    message?: string;
  }> {
    if (!this.client || this.client.status !== 'ready') {
      return {
        status: 'down',
        message: 'Redis client is not connected',
      };
    }

    const start = Date.now();
    try {
      const result = await this.client.ping();
      if (result === 'PONG') {
        return {
          status: 'up',
          latencyMs: Date.now() - start,
        };
      }
      return {
        status: 'down',
        message: `Unexpected ping response: ${result}`,
      };
    } catch (error) {
      return {
        status: 'down',
        message: (error as Error).message,
      };
    }
  }
}
