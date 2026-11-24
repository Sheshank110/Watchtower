import { Injectable } from '@nestjs/common';
import { HealthCheckResult } from '@watchtower/shared';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AppConfigService } from '../config/app-config.service';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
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
    const [dbHealth, redisHealth] = await Promise.all([
      this.prisma.ping(),
      this.redis.ping(),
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
    };
  }
}
