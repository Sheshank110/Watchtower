import {
  AgentStatus,
  CheckOutcome,
  DnsRecordType,
  DomainVerificationStatus,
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

export interface SslCertificateDto {
  id: string;
  monitorId: string;
  issuer: string;
  subject: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  isExpired: boolean;
  hostnameValid: boolean;
  serialNumber: string | null;
  fingerprintSha256: string | null;
  lastCheckedAt: string;
}

export interface MonitorDto {
  id: string;
  organizationId: string;
  name: string;
  type: MonitorType;
  status: MonitorStatus;
  target: string;
  port: number | null;
  intervalSeconds: number;
  timeoutMs: number;
  enabled: boolean;
  failureThreshold: number;
  recoveryThreshold: number;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  expectedStatusCodes: number[];
  followRedirects: boolean;
  dnsRecordType: DnsRecordType | null;
  expectedDnsValues: string[];
  sslExpiryWarningDays: number;
  authorizedTargetConfirmed: boolean;
  uptime24h: number;
  avgLatency24h: number;
  lastCheckedAt: string | null;
  lastStatusChange: string | null;
  nextRunAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  sslCertificate?: SslCertificateDto | null;
  openIncident?: IncidentDto | null;
}

export interface MonitorCheckResultDto {
  id: string;
  organizationId: string;
  monitorId: string;
  outcome: CheckOutcome;
  isUp: boolean;
  statusCode: number | null;
  responseTimeMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  dnsLookupMs: number | null;
  tcpConnectMs: number | null;
  tlsHandshakeMs: number | null;
  metadata: Record<string, unknown> | null;
  probeRegion: string;
  checkedAt: string;
}

export interface MonitorSummaryStatsDto {
  monitorId: string;
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  currentStatus: MonitorStatus;
  uptimePercentage: number;
  avgLatencyMs: number | null;
  lastCheckedAt: string | null;
}

export interface TestMonitorCheckResultDto {
  type: MonitorType;
  target: string;
  outcome: CheckOutcome;
  isUp: boolean;
  statusCode: number | null;
  responseTimeMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  dnsLookupMs: number | null;
  tcpConnectMs: number | null;
  tlsHandshakeMs: number | null;
  metadata: Record<string, unknown> | null;
  checkedAt: string;
}

export interface VerifiedDomainDto {
  id: string;
  organizationId: string;
  domain: string;
  txtRecordName: string;
  verificationToken: string;
  status: DomainVerificationStatus;
  verifiedAt: string | null;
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
  monitorId: string | null;
  monitorName?: string | null;
  title: string;
  reason: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  triggerCheckId: string | null;
  startedAt: string;
  lastObservedAt: string;
  createdAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}
