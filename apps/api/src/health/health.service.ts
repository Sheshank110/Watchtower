import { Injectable, Optional } from '@nestjs/common';
import { HealthCheckResult } from '@watchtower/shared';
import { PrismaService } from '../database/prisma.service';
import { MonitoringQueueService } from '../monitoring/monitoring-queue.service';
import { RedisService } from '../redis/redis.service';
import { AppConfigService } from '../config/app-config.service';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
    @Optional() private readonly monitoringQueue?: MonitoringQueueService,
  ) {}

  checkLiveness() {
    return {
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      version: '0.1.0',
    };
  }

  async checkReadiness(): Promise<HealthCheckResult> {
    const [dbHealth, redisHealth, queueHealth] = await Promise.all([
      this.prisma.ping(),
      this.redis.ping(),
      this.monitoringQueue ? this.monitoringQueue.getQueueHealth() : Promise.resolve(null),
    ]);

    let overallStatus: 'ok' | 'degraded' | 'error' = 'ok';
    if (dbHealth.status === 'down' && redisHealth.status === 'down') {
      overallStatus = 'error';
    } else if (dbHealth.status === 'down' || redisHealth.status === 'down') {
      overallStatus = 'degraded';
    }

    return {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
      version: '0.1.0',
      environment: this.config.nodeEnv,
      services: {
        database: dbHealth,
        redis: redisHealth,
      },
      ...(queueHealth ? { queue: queueHealth } : {}),
    } as HealthCheckResult;
  }
}
