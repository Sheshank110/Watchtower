import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  CSRF_HEADER_NAME,
  CSRF_TOKEN_COOKIE_NAME,
} from '@watchtower/shared';
import { CsrfGuard } from './csrf.guard';

describe('CsrfGuard', () => {
  let reflector: Reflector;
  let guard: CsrfGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new CsrfGuard(reflector);
  });

  function mockContext(params: {
    method: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    skipCsrf?: boolean;
  }): ExecutionContext {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(Boolean(params.skipCsrf));
    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          method: params.method,
          headers: params.headers ?? {},
          cookies: params.cookies ?? {},
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('allows safe GET requests without CSRF header', () => {
    const ctx = mockContext({
      method: 'GET',
      cookies: { [ACCESS_TOKEN_COOKIE_NAME]: 'jwt' },
    });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('blocks mutating cookie-authenticated requests when CSRF header is missing', () => {
    const ctx = mockContext({
      method: 'POST',
      cookies: {
        [ACCESS_TOKEN_COOKIE_NAME]: 'jwt',
        [CSRF_TOKEN_COOKIE_NAME]: 'secret-csrf-123',
      },
    });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('allows mutating cookie-authenticated requests when CSRF header matches cookie', () => {
    const ctx = mockContext({
      method: 'PATCH',
      cookies: {
        [ACCESS_TOKEN_COOKIE_NAME]: 'jwt',
        [CSRF_TOKEN_COOKIE_NAME]: 'secret-csrf-123',
      },
      headers: {
        [CSRF_HEADER_NAME]: 'secret-csrf-123',
      },
    });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('skips CSRF check for Bearer or API-Key header requests', () => {
    const ctx = mockContext({
      method: 'POST',
      headers: { authorization: 'Bearer some-jwt' },
      cookies: { [ACCESS_TOKEN_COOKIE_NAME]: 'jwt' },
    });
    expect(guard.canActivate(ctx)).toBe(true);
  });
});
