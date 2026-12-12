import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes } from '@watchtower/shared';
import { Request, Response } from 'express';
import { AppConfigService } from '../../config/app-config.service';
import { RedisService } from '../../redis/redis.service';
import { RATE_LIMIT_KEY, RateLimitOptions } from '../decorators/security.decorator';

const MAX_MEMORY_ENTRIES = 10_000;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);
  private readonly memoryStore = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );

    const max = options?.max ?? this.config.rateLimitMax;
    const ttlSeconds = options?.ttlSeconds ?? this.config.rateLimitTtl;

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const routeKey = `${req.method}:${req.route?.path || req.path}`;
    const bucketKey = `ratelimit:${routeKey}:${ip}`;

    const { count, ttlRemaining } = await this.incrementBucket(bucketKey, ttlSeconds);

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - count)));

    if (count > max) {
      res.setHeader('Retry-After', String(Math.max(1, ttlRemaining)));
      throw new HttpException(
        {
          error: ErrorCodes.TOO_MANY_REQUESTS,
          message: 'Too many requests. Please slow down and try again shortly.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  private async incrementBucket(
    key: string,
    ttlSeconds: number,
  ): Promise<{ count: number; ttlRemaining: number }> {
    const client = this.redis.getClient();
    if (client && client.status === 'ready') {
      try {
        const count = await client.incr(key);
        if (count === 1) {
          await client.expire(key, ttlSeconds);
        }
        const ttl = await client.ttl(key);
        return { count, ttlRemaining: ttl > 0 ? ttl : ttlSeconds };
      } catch (err) {
        this.logger.warn(
          `Redis rate limiter fallback to memory: ${(err as Error).message}`,
        );
      }
    }

    // In-memory fallback for environments where Redis is disconnected
    const now = Date.now();
    if (this.memoryStore.size >= MAX_MEMORY_ENTRIES) {
      for (const [k, entry] of this.memoryStore.entries()) {
        if (entry.resetAt <= now || this.memoryStore.size >= MAX_MEMORY_ENTRIES) {
          this.memoryStore.delete(k);
          if (this.memoryStore.size < MAX_MEMORY_ENTRIES * 0.8) break;
        }
      }
    }
    const existing = this.memoryStore.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + ttlSeconds * 1000;
      this.memoryStore.set(key, { count: 1, resetAt });
      return { count: 1, ttlRemaining: ttlSeconds };
    }

    existing.count += 1;
    const ttlRemaining = Math.ceil((existing.resetAt - now) / 1000);
    return { count: existing.count, ttlRemaining };
  }
}
