import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes, PermissionCode } from '@watchtower/shared';
import { RequestWithAuth } from '../common/decorators/auth-context.decorator';
import { REQUIRED_PERMISSIONS_KEY } from './permissions.decorator';
import { PermissionsService } from './permissions.service';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissionsService: PermissionsService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<
      PermissionCode[] | undefined
    >(REQUIRED_PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const tenant = request.tenant;

    if (!tenant) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: 'Organization tenant context is required for this operation.',
      });
    }

    const authorized = this.permissionsService.hasPermissions(
      tenant.permissions,
      requiredPermissions,
    );

    if (!authorized) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: `Insufficient permissions. Required: ${requiredPermissions.join(', ')}`,
      });
    }

    return true;
  }
}
