import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { requestMetricsRegistry } from '../observability/request-metrics.registry';

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'secret',
  'key',
  'apiKey',
  'password',
  'code',
  'signature',
]);

export function sanitizeUrlForLogs(rawUrl: string): string {
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) return rawUrl;
  const pathname = rawUrl.slice(0, qIndex);
  const query = rawUrl.slice(qIndex + 1);
  try {
    const params = new URLSearchParams(query);
    for (const key of Array.from(params.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key) || SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        params.set(key, '[REDACTED]');
      }
    }
    const serialized = params.toString();
    return serialized ? `${pathname}?${serialized}` : pathname;
  } catch {
    return `${pathname}?[REDACTED]`;
  }
}

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const ctx = context.switchToHttp();
    const req = ctx.getRequest<Request & { correlationId?: string; _loggedDurationRecorded?: boolean }>();
    const res = ctx.getResponse<Response>();

    const incomingCorrelation = req.headers['x-request-id'];
    const correlationId =
      req.correlationId ||
      (typeof incomingCorrelation === 'string' && /^[A-Za-z0-9_.-]{8,64}$/.test(incomingCorrelation)
        ? incomingCorrelation
        : crypto.randomUUID());

    req.correlationId = correlationId;
    res.setHeader('X-Request-Id', correlationId);

    const { method, originalUrl, ip } = req;
    const safeUrl = sanitizeUrlForLogs(originalUrl || req.url);
    const userAgent = (req.get('user-agent') || 'unknown').slice(0, 120);
    const startTime = Date.now();

    return next.handle().pipe(
      tap({
        next: () => {
          const statusCode = res.statusCode;
          const durationMs = Date.now() - startTime;
          req._loggedDurationRecorded = true;
          requestMetricsRegistry.record(statusCode, durationMs);
          this.logger.log(
            JSON.stringify({
              correlationId,
              method,
              path: safeUrl,
              statusCode,
              durationMs,
              ip,
              ua: userAgent,
            }),
          );
        },
        error: () => {
          const durationMs = Date.now() - startTime;
          const statusCode = res.statusCode >= 400 ? res.statusCode : 500;
          req._loggedDurationRecorded = true;
          requestMetricsRegistry.record(statusCode, durationMs);
        },
      }),
    );
  }
}
