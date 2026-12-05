import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Permissions, ROLE_PERMISSIONS, UserRole } from '@watchtower/shared';
import { PermissionsGuard } from './permissions.guard';
import { PermissionsService } from './permissions.service';

describe('PermissionsGuard', () => {
  let reflector: Reflector;
  let guard: PermissionsGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new PermissionsGuard(reflector, new PermissionsService());
  });

  function createContext(
    permissions: readonly string[] | null,
    requiredPermissions: string[],
  ): ExecutionContext {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue(requiredPermissions);

    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          tenant: permissions
            ? {
                organizationId: 'org-1',
                role: UserRole.MEMBER,
                permissions,
              }
            : undefined,
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('allows OWNER all permissions', () => {
    const ctx = createContext(ROLE_PERMISSIONS[UserRole.OWNER], [
      Permissions.ORG_DELETE,
      Permissions.API_KEY_CREATE,
    ]);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows ADMIN to invite and manage API keys but rejects ORG_DELETE', () => {
    expect(
      guard.canActivate(
        createContext(ROLE_PERMISSIONS[UserRole.ADMIN], [
          Permissions.INVITATION_CREATE,
          Permissions.API_KEY_CREATE,
        ]),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        createContext(ROLE_PERMISSIONS[UserRole.ADMIN], [Permissions.ORG_DELETE]),
      ),
    ).toThrow(ForbiddenException);
  });

  it('restricts VIEWER to read-only permissions', () => {
    expect(
      guard.canActivate(
        createContext(ROLE_PERMISSIONS[UserRole.VIEWER], [
          Permissions.ORG_READ,
          Permissions.MEMBER_READ,
        ]),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        createContext(ROLE_PERMISSIONS[UserRole.VIEWER], [
          Permissions.ORG_UPDATE,
        ]),
      ),
    ).toThrow(ForbiddenException);
  });

  it('rejects requests without tenant context', () => {
    expect(() =>
      guard.canActivate(createContext(null, [Permissions.ORG_READ])),
    ).toThrow(ForbiddenException);
  });
});
