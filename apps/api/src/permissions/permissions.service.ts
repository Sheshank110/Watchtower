import { Injectable } from '@nestjs/common';
import {
  PermissionCode,
  ROLE_PERMISSIONS,
  UserRole,
  hasAllPermissions,
} from '@watchtower/shared';

@Injectable()
export class PermissionsService {
  getPermissionsForRole(role: UserRole): readonly PermissionCode[] {
    return ROLE_PERMISSIONS[role] ?? [];
  }

  hasPermissions(
    grantedPermissions: readonly string[],
    requiredPermissions: PermissionCode[],
  ): boolean {
    return requiredPermissions.every((perm) =>
      grantedPermissions.includes(perm),
    );
  }

  roleHasPermissions(
    role: UserRole,
    requiredPermissions: PermissionCode[],
  ): boolean {
    return hasAllPermissions(role, requiredPermissions);
  }
}
