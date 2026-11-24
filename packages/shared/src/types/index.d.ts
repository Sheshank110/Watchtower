import { AgentStatus, IncidentSeverity, IncidentStatus, MonitorStatus, MonitorType, SubscriptionTier, UserRole } from '../enums';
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
    mfaEnabled: boolean;
    createdAt: string;
}
export interface OrganizationDto {
    id: string;
    name: string;
    slug: string;
    role: UserRole;
    subscriptionTier: SubscriptionTier;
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
//# sourceMappingURL=index.d.ts.map