import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes, PlatformRole } from '@watchtower/shared';
import { RequestWithAuth } from '../decorators/auth-context.decorator';

export const PLATFORM_ROLES_KEY = 'watchtower_platform_roles';

export const RequirePlatformRoles = (...roles: PlatformRole[]) =>
  SetMetadata(PLATFORM_ROLES_KEY, roles);

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const principal = request.user;

    // API keys and standard customers are never allowed platform admin privileges
    if (!principal || principal.authType !== 'jwt') {
      throw new ForbiddenException({
        code: ErrorCodes.PLATFORM_ADMIN_REQUIRED,
        message: 'Platform administrator JWT session required.',
      });
    }

    const allowedRoles = this.reflector.getAllAndOverride<PlatformRole[]>(
      PLATFORM_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    ) ?? [
      PlatformRole.PLATFORM_SUPPORT,
      PlatformRole.PLATFORM_ADMIN,
      PlatformRole.SUPER_ADMIN,
    ];

    const actualRole = principal.platformRole ?? PlatformRole.USER;
    if (actualRole === PlatformRole.USER || !allowedRoles.includes(actualRole)) {
      throw new ForbiddenException({
        code: ErrorCodes.PLATFORM_ADMIN_REQUIRED,
        message: 'Insufficient platform administrator privileges.',
      });
    }

    return true;
  }
}
