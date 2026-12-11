import {
  AgentCredentialStatus,
  AgentStatus,
  ApplicationEnvironment,
  ApplicationHealthStatus,
  CheckOutcome,
  DnsRecordType,
  DomainVerificationStatus,
  EquipmentCategory,
  IncidentSeverity,
  IncidentStatus,
  IntegrationCategory,
  IntegrationHealthStatus,
  InvitationStatus,
  IoTProtocol,
  JobRunStatus,
  MonitorStatus,
  MonitorType,
  NetworkDeviceType,
  SecurityEventCategory,
  SecurityEventStatus,
  SecuritySeverity,
  SnmpAuthProtocol,
  SnmpPrivProtocol,
  SnmpSecurityLevel,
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

export interface AgentEnrollmentTokenDto {
  id: string;
  organizationId: string;
  name: string;
  tokenPrefix: string;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isExpired: boolean;
  isRevoked: boolean;
  isExhausted: boolean;
}

export interface CreatedAgentEnrollmentTokenDto {
  token: AgentEnrollmentTokenDto;
  rawToken: string;
}

export interface AgentCredentialInfoDto {
  id: string;
  agentId: string;
  keyPrefix: string;
  status: AgentCredentialStatus;
  lastUsedAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface AgentEnrolledResponseDto {
  agentId: string;
  organizationId: string;
  agentCredential: string;
  credentialPrefix: string;
  heartbeatIntervalSeconds: number;
  metricsIntervalSeconds: number;
  missedHeartbeatThreshold: number;
}

export interface AgentRotatedCredentialDto {
  agentId: string;
  credential: AgentCredentialInfoDto;
  rawCredential: string;
}

export interface AgentProcessDto {
  id?: string;
  pid: number;
  name: string;
  cpuPercent: number | null;
  memoryPercent: number | null;
  memoryBytes: string | null;
  state: string;
}

export interface AgentServiceDto {
  id?: string;
  name: string;
  displayName?: string | null;
  status: string;
  activeState?: string | null;
  supported: boolean;
  unsupportedReason?: string | null;
}

export interface AgentMetricSampleDto {
  id: string;
  agentId: string;
  organizationId: string;
  cpuUsagePercent: number | null;
  cpuLogicalCores: number;
  cpuPhysicalCores: number | null;
  loadAvg1m: number | null;
  loadAvg5m: number | null;
  loadAvg15m: number | null;
  memoryTotalBytes: string;
  memoryUsedBytes: string;
  memoryAvailableBytes: string;
  memoryUsagePercent: number;
  swapTotalBytes: string | null;
  swapUsedBytes: string | null;
  diskUsage: Array<Record<string, unknown>>;
  networkIo: Array<Record<string, unknown>>;
  capabilities?: Record<string, unknown> | null;
  collectedAt: string;
}

export interface AgentDto {
  id: string;
  organizationId: string;
  hostname: string;
  platform: string;
  osDistro: string;
  osRelease: string;
  architecture: string;
  manufacturer: string | null;
  deviceModel: string | null;
  cpuModel: string | null;
  cpuCores: number;
  totalMemoryBytes: string;
  diskSummary: Array<Record<string, unknown>>;
  agentVersion: string;
  status: AgentStatus;
  heartbeatIntervalSeconds: number;
  metricsIntervalSeconds: number;
  missedHeartbeatThreshold: number;
  monitoredProcesses: string[];
  monitoredServices: string[];
  lastHeartbeatAt: string | null;
  lastSuccessfulCommunicationAt: string | null;
  enrolledAt: string | null;
  revokedAt: string | null;
  ipAddress: string | null;
  createdAt: string;
  updatedAt: string;
  latestMetric?: AgentMetricSampleDto | null;
  services?: AgentServiceDto[];
  processes?: AgentProcessDto[];
  credentials?: AgentCredentialInfoDto[];
}

export interface AgentStatusSummaryDto {
  agentId: string;
  organizationId: string;
  hostname: string;
  status: AgentStatus;
  agentVersion: string;
  heartbeatIntervalSeconds: number;
  missedHeartbeatThreshold: number;
  lastHeartbeatAt: string | null;
  lastSuccessfulCommunicationAt: string | null;
  heartbeatLagSeconds: number | null;
  enrolledAt: string | null;
  revokedAt: string | null;
}

export interface AgentHeartbeatResponseDto {
  accepted: true;
  agentId: string;
  status: AgentStatus;
  recoveredFromOffline: boolean;
  config: {
    heartbeatIntervalSeconds: number;
    metricsIntervalSeconds: number;
    missedHeartbeatThreshold: number;
    monitoredProcesses: string[];
    monitoredServices: string[];
  };
}

export interface ApplicationDto {
  id: string;
  organizationId: string;
  name: string;
  environment: ApplicationEnvironment;
  version: string | null;
  healthStatus: ApplicationHealthStatus;
  apiKeyPrefix: string;
  heartbeatIntervalSeconds: number;
  failureThreshold: number;
  missedHeartbeatCount: number;
  uptimePercent: number;
  lastHeartbeatAt: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedApplicationDto {
  application: ApplicationDto;
  rawApiKey: string;
}

export interface ApplicationJobDto {
  id: string;
  organizationId: string;
  applicationId: string;
  jobKey: string;
  name: string;
  category: string;
  expectedIntervalSeconds: number | null;
  maxDurationMs: number | null;
  failureThreshold: number;
  consecutiveFailures: number;
  status: JobRunStatus;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastFailedAt: string | null;
  lastDurationMs: number | null;
  createdAt: string;
}

export interface ApplicationJobExecutionDto {
  id: string;
  jobId: string;
  status: JobRunStatus;
  durationMs: number | null;
  errorMessage: string | null;
  metadata: Record<string, unknown> | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface NetworkInterfaceDto {
  id: string;
  deviceId: string;
  ifIndex: number;
  name: string;
  adminStatus: string;
  operStatus: string;
  speedMbps: number | null;
  inOctets: string;
  outOctets: string;
  inErrors: number;
  outErrors: number;
  inDiscards: number;
  outDiscards: number;
  updatedAt: string;
}

export interface NetworkDeviceDto {
  id: string;
  organizationId: string;
  name: string;
  deviceType: NetworkDeviceType;
  vendor: string | null;
  model: string | null;
  ipAddress: string;
  snmpVersion: string;
  snmpPort: number;
  snmpSecurityLevel: SnmpSecurityLevel | null;
  snmpAuthProtocol: SnmpAuthProtocol | null;
  snmpPrivProtocol: SnmpPrivProtocol | null;
  pollIntervalSeconds: number;
  timeoutMs: number;
  enabled: boolean;
  isOnline: boolean;
  sysObjectId: string | null;
  sysUptimeSeconds: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  interfaces?: NetworkInterfaceDto[];
}

export interface NetworkMetricSampleDto {
  id: string;
  deviceId: string;
  isAvailable: boolean;
  uptimeSeconds: number | null;
  cpuPercent: number | null;
  memoryPercent: number | null;
  responseTimeMs: number;
  interfacesSummary: Array<Record<string, unknown>>;
  errorMessage: string | null;
  collectedAt: string;
}

export interface SecurityEventDto {
  id: string;
  organizationId: string;
  agentId: string | null;
  relatedUserId: string | null;
  source: string;
  category: SecurityEventCategory;
  eventType: string;
  severity: SecuritySeverity;
  description: string;
  sourceIp: string | null;
  processingStatus: SecurityEventStatus;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
  createdAt: string;
}

export interface SecurityDetectionRuleDto {
  id: string;
  organizationId: string;
  ruleKey: string;
  name: string;
  description: string;
  enabled: boolean;
  category: SecurityEventCategory;
  severity: SecuritySeverity;
  threshold: number;
  windowSeconds: number;
  cooldownSeconds: number;
  conditions: Record<string, unknown>;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface SecurityDetectionDto {
  id: string;
  organizationId: string;
  ruleId: string;
  ruleName?: string;
  title: string;
  severity: SecuritySeverity;
  status: IncidentStatus;
  eventCount: number;
  lastEventAt: string;
  resolvedAt: string | null;
  createdAt: string;
}

export interface IoTDeviceDto {
  id: string;
  organizationId: string;
  name: string;
  deviceType: string;
  category: EquipmentCategory;
  protocol: IoTProtocol;
  mqttTopic: string | null;
  endpointUrl: string | null;
  deviceKeyPrefix: string;
  isOnline: boolean;
  lastPingAt: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  latestTelemetry?: Array<Record<string, unknown>>;
}

export interface CreatedIoTDeviceDto {
  device: IoTDeviceDto;
  rawDeviceKey: string;
}

export interface IntegrationDto {
  id: string;
  organizationId: string;
  vendor: string;
  name: string;
  category: IntegrationCategory;
  authMethod: string;
  enabled: boolean;
  isTestFixture: boolean;
  healthStatus: IntegrationHealthStatus;
  config: Record<string, unknown>;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationExecutionDto {
  id: string;
  integrationId: string;
  action: string;
  status: string;
  durationMs: number;
  summary: string | null;
  errorMessage: string | null;
  executedAt: string;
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
