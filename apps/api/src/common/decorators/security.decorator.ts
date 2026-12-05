import { SetMetadata } from '@nestjs/common';

export const SKIP_CSRF_KEY = 'skipCsrf';
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);

export const RATE_LIMIT_KEY = 'rateLimit';
export interface RateLimitOptions {
  max: number;
  ttlSeconds: number;
}
export const RateLimit = (max: number, ttlSeconds = 60) =>
  SetMetadata(RATE_LIMIT_KEY, { max, ttlSeconds } satisfies RateLimitOptions);
