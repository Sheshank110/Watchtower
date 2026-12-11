import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { PermissionCode, PlatformRole, UserRole } from '@watchtower/shared';
import { Request } from 'express';

export interface AuthenticatedPrincipal {
  id: string;
  email?: string;
  fullName?: string;
  platformRole?: PlatformRole;
  sessionId?: string;
  authType: 'jwt' | 'api_key';
  apiKeyId?: string;
  apiKeyOrganizationId?: string;
  apiKeyScopes?: string[];
}

export interface TenantContext {
  organizationId: string;
  role: UserRole;
  permissions: readonly PermissionCode[];
  membershipId?: string;
}

export interface RequestWithAuth extends Request {
  user?: AuthenticatedPrincipal;
  tenant?: TenantContext;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedPrincipal => {
    const request = ctx.switchToHttp().getRequest<RequestWithAuth>();
    return request.user!;
  },
);

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const request = ctx.switchToHttp().getRequest<RequestWithAuth>();
    return request.tenant!;
  },
);
