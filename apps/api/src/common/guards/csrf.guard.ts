import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  API_KEY_HEADER_NAME,
  CSRF_HEADER_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  ErrorCodes,
  REFRESH_TOKEN_COOKIE_NAME,
} from '@watchtower/shared';
import { Request } from 'express';
import { SKIP_CSRF_KEY } from '../decorators/security.decorator';
import { constantTimeEquals } from '../utils/crypto.util';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();

    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    const skipCsrf = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skipCsrf) {
      return true;
    }

    // Non-cookie clients authenticating strictly with Bearer or API Key headers are exempt
    const hasAuthorizationHeader = Boolean(req.headers['authorization']);
    const hasApiKeyHeader = Boolean(req.headers[API_KEY_HEADER_NAME]);
    if (hasAuthorizationHeader || hasApiKeyHeader) {
      return true;
    }

    const cookies = (req.cookies as Record<string, string> | undefined) ?? {};
    const usesCookieAuth =
      Boolean(cookies[ACCESS_TOKEN_COOKIE_NAME]) ||
      Boolean(cookies[REFRESH_TOKEN_COOKIE_NAME]);

    if (!usesCookieAuth) {
      return true;
    }

    const cookieCsrf = cookies[CSRF_TOKEN_COOKIE_NAME];
    const headerCsrf = req.headers[CSRF_HEADER_NAME];

    if (
      typeof cookieCsrf !== 'string' ||
      typeof headerCsrf !== 'string' ||
      !cookieCsrf ||
      !constantTimeEquals(cookieCsrf, headerCsrf)
    ) {
      throw new ForbiddenException({
        error: ErrorCodes.CSRF_TOKEN_INVALID,
        message: 'Invalid or missing CSRF token.',
      });
    }

    return true;
  }
}
