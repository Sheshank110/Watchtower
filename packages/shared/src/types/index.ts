import {
  AgentStatus,
  IncidentSeverity,
  IncidentStatus,
  InvitationStatus,
  MonitorStatus,
  MonitorType,
  SubscriptionTier,
  UserRole,
} from '../enums';
import { PermissionCode } from '../permissions';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface ApiResponse<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
}

export interface ApiErrorDetail {
  field?: string;
  issue: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    statusCode: number;
    details?: ApiErrorDetail[];
  };
}

export type ApiResult<T> = ApiResponse<T> | ApiErrorResponse;

export interface ServiceHealth {
  status: 'up' | 'down';
  latencyMs?: number;
  message?: string;
}

export interface HealthCheckResult {
  status: 'ok' | 'degraded' | 'error';
  timestamp: string;
  uptime: number;
  version: string;
  environment: string;
  services: {
    database: ServiceHealth;
    redis: ServiceHealth;
  };
}

export interface UserDto {
  id: string;
  email: string;
  fullName: string;
  isEmailVerified: boolean;
  emailVerifiedAt?: string | null;
  mfaEnabled: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
}

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  role: UserRole;
  permissions: readonly PermissionCode[];
  subscriptionTier: SubscriptionTier;
  memberCount?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface AuthSessionResponseDto {
  user: UserDto;
  organizations: OrganizationDto[];
  activeOrganizationId: string | null;
  accessToken?: string;
}

export interface OrganizationMemberDto {
  id: string;
  organizationId: string;
  userId: string;
  role: UserRole;
  fullName: string;
  email: string;
  isEmailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationInvitationDto {
  id: string;
  organizationId: string;
  organizationName?: string;
  email: string;
  role: UserRole;
  status: InvitationStatus;
  invitedByName?: string;
  expiresAt: string;
  createdAt: string;
}

export interface ApiKeyDto {
  id: string;
  organizationId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  createdBy: {
    id: string;
    fullName: string;
    email: string;
  };
}

export interface CreatedApiKeyDto {
  apiKey: ApiKeyDto;
  rawKey: string;
}

export interface UserSessionDto {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  lastActivityAt: string;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface AuditLogDto {
  id: string;
  organizationId: string | null;
  userId: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface MonitorDto {
  id: string;
  organizationId: string;
  name: string;
  type: MonitorType;
  status: MonitorStatus;
  target: string;
  intervalSeconds: number;
  uptime24h: number;
  avgLatency24h: number;
  lastCheckedAt?: string;
  createdAt: string;
}

export interface AgentDto {
  id: string;
  organizationId: string;
  hostname: string;
  platform: string;
  osDistro: string;
  status: AgentStatus;
  cpuCores: number;
  totalMemoryBytes: string;
  lastHeartbeatAt?: string;
  createdAt: string;
}

export interface IncidentDto {
  id: string;
  organizationId: string;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  createdAt: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
}
