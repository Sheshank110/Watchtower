import { UserRole } from '../enums';

export const Permissions = {
  // Organization
  ORG_READ: 'organization:read',
  ORG_UPDATE: 'organization:update',
  ORG_DELETE: 'organization:delete',

  // Memberships
  MEMBER_READ: 'member:read',
  MEMBER_UPDATE_ROLE: 'member:update_role',
  MEMBER_REMOVE: 'member:remove',

  // Invitations
  INVITATION_READ: 'invitation:read',
  INVITATION_CREATE: 'invitation:create',
  INVITATION_REVOKE: 'invitation:revoke',

  // API Keys
  API_KEY_READ: 'api_key:read',
  API_KEY_CREATE: 'api_key:create',
  API_KEY_ROTATE: 'api_key:rotate',
  API_KEY_REVOKE: 'api_key:revoke',

  // Audit Logs
  AUDIT_READ: 'audit:read',

  // Monitoring & Resources (prepared for subsequent phases)
  MONITOR_READ: 'monitor:read',
  MONITOR_WRITE: 'monitor:write',
  INCIDENT_READ: 'incident:read',
  INCIDENT_MANAGE: 'incident:manage',
  BILLING_READ: 'billing:read',
  BILLING_MANAGE: 'billing:manage',
} as const;

export type PermissionCode = (typeof Permissions)[keyof typeof Permissions];

export const ALL_PERMISSIONS: PermissionCode[] = Object.values(Permissions);

export const ROLE_PERMISSIONS: Record<UserRole, readonly PermissionCode[]> = {
  [UserRole.OWNER]: ALL_PERMISSIONS,
  [UserRole.ADMIN]: [
    Permissions.ORG_READ,
    Permissions.ORG_UPDATE,
    Permissions.MEMBER_READ,
    Permissions.MEMBER_UPDATE_ROLE,
    Permissions.MEMBER_REMOVE,
    Permissions.INVITATION_READ,
    Permissions.INVITATION_CREATE,
    Permissions.INVITATION_REVOKE,
    Permissions.API_KEY_READ,
    Permissions.API_KEY_CREATE,
    Permissions.API_KEY_ROTATE,
    Permissions.API_KEY_REVOKE,
    Permissions.AUDIT_READ,
    Permissions.MONITOR_READ,
    Permissions.MONITOR_WRITE,
    Permissions.INCIDENT_READ,
    Permissions.INCIDENT_MANAGE,
  ],
  [UserRole.MEMBER]: [
    Permissions.ORG_READ,
    Permissions.MEMBER_READ,
    Permissions.MONITOR_READ,
    Permissions.MONITOR_WRITE,
    Permissions.INCIDENT_READ,
    Permissions.INCIDENT_MANAGE,
  ],
  [UserRole.VIEWER]: [
    Permissions.ORG_READ,
    Permissions.MEMBER_READ,
    Permissions.MONITOR_READ,
    Permissions.INCIDENT_READ,
  ],
  [UserRole.BILLING]: [
    Permissions.ORG_READ,
    Permissions.BILLING_READ,
    Permissions.BILLING_MANAGE,
  ],
};

export const ASSIGNABLE_API_KEY_SCOPES: PermissionCode[] = [
  Permissions.ORG_READ,
  Permissions.MEMBER_READ,
  Permissions.AUDIT_READ,
  Permissions.MONITOR_READ,
  Permissions.MONITOR_WRITE,
  Permissions.INCIDENT_READ,
  Permissions.INCIDENT_MANAGE,
];

export function hasPermission(
  role: UserRole,
  requiredPermission: PermissionCode,
): boolean {
  return ROLE_PERMISSIONS[role]?.includes(requiredPermission) ?? false;
}

export function hasAllPermissions(
  role: UserRole,
  requiredPermissions: PermissionCode[],
): boolean {
  const granted = ROLE_PERMISSIONS[role] ?? [];
  return requiredPermissions.every((perm) => granted.includes(perm));
}
