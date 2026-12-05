import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  ErrorCodes,
  ORGANIZATION_HEADER_NAME,
  PermissionCode,
  UserRole,
} from '@watchtower/shared';
import { RequestWithAuth } from '../common/decorators/auth-context.decorator';
import { PrismaService } from '../database/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionsService: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const principal = request.user;

    if (!principal) {
      throw new ForbiddenException({
        error: ErrorCodes.UNAUTHORIZED,
        message: 'Authentication required before tenant validation.',
      });
    }

    const paramOrgId = request.params?.['organizationId'];
    const headerOrgId = request.headers[ORGANIZATION_HEADER_NAME];
    const organizationId =
      (typeof paramOrgId === 'string' && paramOrgId) ||
      (typeof headerOrgId === 'string' && headerOrgId) ||
      principal.apiKeyOrganizationId;

    if (!organizationId) {
      throw new BadRequestException({
        error: ErrorCodes.BAD_REQUEST,
        message: 'Organization ID is required.',
      });
    }

    if (!UUID_REGEX.test(organizationId)) {
      throw new BadRequestException({
        error: ErrorCodes.VALIDATION_ERROR,
        message: 'Invalid organization ID format.',
      });
    }

    if (principal.authType === 'api_key') {
      if (principal.apiKeyOrganizationId !== organizationId) {
        throw new ForbiddenException({
          error: ErrorCodes.TENANT_MISMATCH,
          message: 'API key is not authorized for the requested organization.',
        });
      }

      const org = await this.prisma.organization.findFirst({
        where: { id: organizationId, deletedAt: null },
        select: { id: true },
      });

      if (!org) {
        throw new ForbiddenException({
          error: ErrorCodes.FORBIDDEN,
          message: 'Organization does not exist or is archived.',
        });
      }

      request.tenant = {
        organizationId,
        role: UserRole.ADMIN,
        permissions: (principal.apiKeyScopes ?? []) as PermissionCode[],
      };
      return true;
    }

    const membership = await this.prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: principal.id,
        },
      },
      include: {
        organization: {
          select: { id: true, deletedAt: true },
        },
      },
    });

    if (!membership || membership.organization.deletedAt !== null) {
      throw new ForbiddenException({
        error: ErrorCodes.FORBIDDEN,
        message: 'You are not a member of this organization.',
      });
    }

    const role = membership.role as UserRole;
    request.tenant = {
      organizationId,
      role,
      permissions: this.permissionsService.getPermissionsForRole(role),
      membershipId: membership.id,
    };

    return true;
  }
}
