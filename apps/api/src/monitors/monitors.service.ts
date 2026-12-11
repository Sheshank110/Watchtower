import * as crypto from 'node:crypto';
import * as dns from 'node:dns/promises';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  DnsRecordType,
  DomainVerificationStatus,
  IncidentStatus,
  Monitor,
  MonitorStatus,
  MonitorType,
  Prisma,
} from '@watchtower/database';
import {
  executeMonitorCheck,
  ResolvedAddress,
  sanitizeTargetForLogs,
  TargetValidationError,
  ValidatedTarget,
  validateMonitorTarget,
} from '@watchtower/monitoring';
import {
  CheckOutcome,
  DnsRecordType as SharedDnsRecordType,
  DomainVerificationStatus as SharedDomainVerificationStatus,
  ErrorCodes,
  IncidentDto,
  MonitorCheckResultDto,
  MonitorDto,
  MonitorStatus as SharedMonitorStatus,
  MonitorSummaryStatsDto,
  MonitorType as SharedMonitorType,
  PaginationMeta,
  SslCertificateDto,
  TestMonitorCheckResultDto,
  VerifiedDomainDto,
} from '@watchtower/shared';
import {
  CreateDomainVerificationDto,
  CreateMonitorDto,
  ListIncidentsQueryDto,
  ListMonitorChecksQueryDto,
  ListMonitorsQueryDto,
  TestMonitorDto,
  UpdateMonitorDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { AppConfigService } from '../config/app-config.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { PrismaService } from '../database/prisma.service';
import { mapIncidentToDto } from '../incidents/incidents.service';
import { MonitoringQueueService } from '../monitoring/monitoring-queue.service';

export const MONITOR_DNS_LOOKUP_TOKEN = 'MONITOR_DNS_LOOKUP_TOKEN';

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

type MonitorWithRelations = Monitor & {
  sslCertificate?: {
    id: string;
    monitorId: string;
    issuer: string;
    subject: string;
    validFrom: Date;
    validTo: Date;
    daysRemaining: number;
    isExpired: boolean;
    hostnameValid: boolean;
    serialNumber: string | null;
    fingerprintSha256: string | null;
    lastCheckedAt: Date;
  } | null;
  incidents?: Array<{
    id: string;
    organizationId: string;
    monitorId: string | null;
    title: string;
    severity: string;
    status: string;
    rootCauseSummary: string | null;
    triggerCheckId: string | null;
    startedAt: Date;
    lastObservedAt: Date;
    createdAt: Date;
    acknowledgedAt: Date | null;
    resolvedAt: Date | null;
  }>;
};

function mapSslToDto(
  cert: NonNullable<MonitorWithRelations['sslCertificate']>,
): SslCertificateDto {
  return {
    id: cert.id,
    monitorId: cert.monitorId,
    issuer: cert.issuer,
    subject: cert.subject,
    validFrom: cert.validFrom.toISOString(),
    validTo: cert.validTo.toISOString(),
    daysRemaining: cert.daysRemaining,
    isExpired: cert.isExpired,
    hostnameValid: cert.hostnameValid,
    serialNumber: cert.serialNumber,
    fingerprintSha256: cert.fingerprintSha256,
    lastCheckedAt: cert.lastCheckedAt.toISOString(),
  };
}

function mapMonitorToDto(monitor: MonitorWithRelations): MonitorDto {
  const openIncident = monitor.incidents?.[0];
  return {
    id: monitor.id,
    organizationId: monitor.organizationId,
    name: monitor.name,
    type: monitor.type as SharedMonitorType,
    status: monitor.status as SharedMonitorStatus,
    target: monitor.target,
    port: monitor.port,
    intervalSeconds: monitor.intervalSeconds,
    timeoutMs: monitor.timeoutMs,
    enabled: monitor.enabled,
    failureThreshold: monitor.failureThreshold,
    recoveryThreshold: monitor.recoveryThreshold,
    consecutiveFailures: monitor.consecutiveFailures,
    consecutiveSuccesses: monitor.consecutiveSuccesses,
    expectedStatusCodes: monitor.expectedStatusCodes,
    followRedirects: monitor.followRedirects,
    dnsRecordType: (monitor.dnsRecordType as SharedDnsRecordType | null) ?? null,
    expectedDnsValues: monitor.expectedDnsValues,
    sslExpiryWarningDays: monitor.sslExpiryWarningDays,
    authorizedTargetConfirmed: monitor.authorizedTargetConfirmed,
    uptime24h: monitor.uptime24h,
    avgLatency24h: monitor.avgLatency24h,
    lastCheckedAt: monitor.lastCheckedAt ? monitor.lastCheckedAt.toISOString() : null,
    lastStatusChange: monitor.lastStatusChange ? monitor.lastStatusChange.toISOString() : null,
    nextRunAt: monitor.nextRunAt ? monitor.nextRunAt.toISOString() : null,
    createdByUserId: monitor.createdByUserId,
    createdAt: monitor.createdAt.toISOString(),
    updatedAt: monitor.updatedAt.toISOString(),
    sslCertificate: monitor.sslCertificate ? mapSslToDto(monitor.sslCertificate) : null,
    openIncident: openIncident
      ? mapIncidentToDto({ ...openIncident, monitor: { name: monitor.name } })
      : null,
  };
}

@Injectable()
export class MonitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
    private readonly queueService: MonitoringQueueService,
    @Optional()
    @Inject(MONITOR_DNS_LOOKUP_TOKEN)
    private readonly customDnsLookup?: (hostname: string) => Promise<ResolvedAddress[]>,
    @Optional()
    private readonly entitlements?: EntitlementsService,
  ) {}

  private assertIntervalBounds(intervalSeconds: number): void {
    const min = this.config.minMonitorIntervalSeconds;
    const max = this.config.maxMonitorIntervalSeconds;
    if (intervalSeconds < min || intervalSeconds > max) {
      throw new BadRequestException({
        code: ErrorCodes.VALIDATION_ERROR,
        message: `Monitor interval must be between ${min} and ${max} seconds`,
      });
    }
  }

  private async validateTargetOrThrow(
    type: SharedMonitorType,
    target: string,
    port?: number | null,
  ): Promise<ValidatedTarget> {
    try {
      return await validateMonitorTarget(type, target, port, {
        allowPrivateNetworkTargets: this.config.allowPrivateNetworkTargets,
        dnsLookup: this.customDnsLookup,
      });
    } catch (error) {
      if (error instanceof TargetValidationError) {
        throw new BadRequestException({
          code: ErrorCodes.TARGET_VALIDATION_FAILED,
          message: error.message,
        });
      }
      throw error;
    }
  }

  private async ensureDomainVerifiedForSubMinuteChecks(
    organizationId: string,
    hostname: string,
    intervalSeconds: number,
  ): Promise<void> {
    if (intervalSeconds >= 60) {
      return;
    }

    const candidates = new Set<string>([hostname]);
    const parts = hostname.split('.');
    if (parts.length > 2) {
      candidates.add(parts.slice(-2).join('.'));
    }

    const verified = await this.prisma.forTenant(organizationId).verifiedDomain.findFirst({
      where: {
        organizationId,
        domain: { in: Array.from(candidates) },
        status: DomainVerificationStatus.VERIFIED,
      },
    });

    if (!verified) {
      throw new BadRequestException({
        code: ErrorCodes.DOMAIN_NOT_VERIFIED,
        message: `High-frequency intervals (< 60s) require DNS TXT domain ownership verification for "${hostname}"`,
      });
    }
  }

  private async requireMonitor(organizationId: string, monitorId: string) {
    const monitor = await this.prisma.forTenant(organizationId).monitor.findFirst({
      where: {
        id: monitorId,
        organizationId,
        deletedAt: null,
      },
    });

    if (!monitor) {
      throw new NotFoundException({
        code: ErrorCodes.MONITOR_NOT_FOUND,
        message: 'Monitor not found in this organization',
      });
    }

    return monitor;
  }

  async createMonitor(params: {
    organizationId: string;
    userId: string;
    dto: CreateMonitorDto;
    meta: RequestMeta;
  }): Promise<MonitorDto> {
    const { organizationId, userId, dto, meta } = params;

    await this.entitlements?.assertQuotaAvailable(organizationId, 'monitor');
    this.assertIntervalBounds(dto.intervalSeconds);
    const validatedTarget = await this.validateTargetOrThrow(
      dto.type,
      dto.target,
      dto.port ?? null,
    );
    await this.ensureDomainVerifiedForSubMinuteChecks(
      organizationId,
      validatedTarget.hostname,
      dto.intervalSeconds,
    );

    const enabled = dto.enabled ?? true;
    const status = enabled ? MonitorStatus.PENDING : MonitorStatus.PAUSED;

    const created = await this.prisma.forTenant(organizationId).monitor.create({
      data: {
        organizationId,
        createdByUserId: userId,
        name: dto.name,
        type: dto.type as MonitorType,
        status,
        target: dto.target,
        port: validatedTarget.port,
        intervalSeconds: dto.intervalSeconds,
        timeoutMs: dto.timeoutMs,
        timeoutSeconds: Math.max(1, Math.ceil(dto.timeoutMs / 1000)),
        enabled,
        isPaused: !enabled,
        expectedStatusCodes: dto.expectedStatusCodes,
        followRedirects: dto.followRedirects,
        dnsRecordType: (dto.dnsRecordType as DnsRecordType | null) ?? null,
        expectedDnsValues: dto.expectedDnsValues ?? [],
        sslExpiryWarningDays: dto.sslExpiryWarningDays,
        failureThreshold: dto.failureThreshold,
        recoveryThreshold: dto.recoveryThreshold,
        authorizedTargetConfirmed: dto.authorizedTargetConfirmed,
        nextRunAt: enabled ? new Date(Date.now() + dto.intervalSeconds * 1000) : null,
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'MONITOR_CREATED',
      entity: 'Monitor',
      entityId: created.id,
      metadata: {
        name: created.name,
        type: created.type,
        target: sanitizeTargetForLogs(created.target),
        intervalSeconds: created.intervalSeconds,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.queueService.syncMonitorSchedule(created);
    return mapMonitorToDto(created);
  }

  async listMonitors(
    organizationId: string,
    query: ListMonitorsQueryDto,
  ): Promise<{ monitors: MonitorDto[]; meta: PaginationMeta }> {
    const where: Prisma.MonitorWhereInput = {
      organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status as MonitorStatus } : {}),
      ...(query.type ? { type: query.type as MonitorType } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { target: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const tenantDb = this.prisma.forTenant(organizationId);
    const [records, total] = await Promise.all([
      tenantDb.monitor.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          sslCertificate: true,
          incidents: {
            where: {
              status: {
                in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED, IncidentStatus.ACKNOWLEDGED],
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      }),
      tenantDb.monitor.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      monitors: records.map(mapMonitorToDto),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
  }

  async getMonitor(organizationId: string, monitorId: string): Promise<MonitorDto> {
    const monitor = await this.prisma.forTenant(organizationId).monitor.findFirst({
      where: {
        id: monitorId,
        organizationId,
        deletedAt: null,
      },
      include: {
        sslCertificate: true,
        incidents: {
          where: {
            status: {
              in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED, IncidentStatus.ACKNOWLEDGED],
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!monitor) {
      throw new NotFoundException({
        code: ErrorCodes.MONITOR_NOT_FOUND,
        message: 'Monitor not found in this organization',
      });
    }

    return mapMonitorToDto(monitor);
  }

  async updateMonitor(params: {
    organizationId: string;
    monitorId: string;
    userId: string;
    dto: UpdateMonitorDto;
    meta: RequestMeta;
  }): Promise<MonitorDto> {
    const { organizationId, monitorId, userId, dto, meta } = params;
    const existing = await this.requireMonitor(organizationId, monitorId);

    const nextType = (dto.type ?? existing.type) as SharedMonitorType;
    const nextTarget = dto.target ?? existing.target;
    const nextPort = dto.port !== undefined ? dto.port : existing.port;
    const nextInterval = dto.intervalSeconds ?? existing.intervalSeconds;

    this.assertIntervalBounds(nextInterval);
    const validatedTarget = await this.validateTargetOrThrow(
      nextType,
      nextTarget,
      nextPort,
    );
    await this.ensureDomainVerifiedForSubMinuteChecks(
      organizationId,
      validatedTarget.hostname,
      nextInterval,
    );

    const enabled = dto.enabled !== undefined ? dto.enabled : existing.enabled;
    const nextStatus =
      enabled === existing.enabled
        ? existing.status
        : enabled
          ? MonitorStatus.PENDING
          : MonitorStatus.PAUSED;

    const updated = await this.prisma.monitor.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.type !== undefined ? { type: dto.type as MonitorType } : {}),
        ...(dto.target !== undefined ? { target: dto.target } : {}),
        port: validatedTarget.port,
        ...(dto.intervalSeconds !== undefined
          ? { intervalSeconds: dto.intervalSeconds }
          : {}),
        ...(dto.timeoutMs !== undefined
          ? {
              timeoutMs: dto.timeoutMs,
              timeoutSeconds: Math.max(1, Math.ceil(dto.timeoutMs / 1000)),
            }
          : {}),
        ...(dto.enabled !== undefined
          ? { enabled: dto.enabled, isPaused: !dto.enabled, status: nextStatus }
          : {}),
        ...(dto.expectedStatusCodes !== undefined
          ? { expectedStatusCodes: dto.expectedStatusCodes }
          : {}),
        ...(dto.followRedirects !== undefined
          ? { followRedirects: dto.followRedirects }
          : {}),
        ...(dto.dnsRecordType !== undefined
          ? { dnsRecordType: dto.dnsRecordType as DnsRecordType | null }
          : {}),
        ...(dto.expectedDnsValues !== undefined
          ? { expectedDnsValues: dto.expectedDnsValues }
          : {}),
        ...(dto.sslExpiryWarningDays !== undefined
          ? { sslExpiryWarningDays: dto.sslExpiryWarningDays }
          : {}),
        ...(dto.failureThreshold !== undefined
          ? { failureThreshold: dto.failureThreshold }
          : {}),
        ...(dto.recoveryThreshold !== undefined
          ? { recoveryThreshold: dto.recoveryThreshold }
          : {}),
      },
      include: {
        sslCertificate: true,
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'MONITOR_UPDATED',
      entity: 'Monitor',
      entityId: updated.id,
      metadata: {
        name: updated.name,
        type: updated.type,
        target: sanitizeTargetForLogs(updated.target),
        intervalSeconds: updated.intervalSeconds,
        enabled: updated.enabled,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.queueService.syncMonitorSchedule(updated);
    return mapMonitorToDto(updated);
  }

  async pauseMonitor(
    organizationId: string,
    monitorId: string,
    userId: string,
    meta: RequestMeta,
  ): Promise<MonitorDto> {
    const existing = await this.requireMonitor(organizationId, monitorId);

    const updated = await this.prisma.monitor.update({
      where: { id: existing.id },
      data: {
        enabled: false,
        isPaused: true,
        status: MonitorStatus.PAUSED,
        lastStatusChange: new Date(),
        nextRunAt: null,
      },
    });

    await this.queueService.removeMonitorSchedule(updated.id);

    await this.auditService.log({
      organizationId,
      userId,
      action: 'MONITOR_PAUSED',
      entity: 'Monitor',
      entityId: updated.id,
      metadata: { name: updated.name },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return mapMonitorToDto(updated);
  }

  async resumeMonitor(
    organizationId: string,
    monitorId: string,
    userId: string,
    meta: RequestMeta,
  ): Promise<MonitorDto> {
    const existing = await this.requireMonitor(organizationId, monitorId);

    const updated = await this.prisma.monitor.update({
      where: { id: existing.id },
      data: {
        enabled: true,
        isPaused: false,
        status: MonitorStatus.PENDING,
        consecutiveFailures: 0,
        consecutiveSuccesses: 0,
        lastStatusChange: new Date(),
        nextRunAt: new Date(Date.now() + existing.intervalSeconds * 1000),
      },
    });

    await this.queueService.syncMonitorSchedule(updated);

    await this.auditService.log({
      organizationId,
      userId,
      action: 'MONITOR_RESUMED',
      entity: 'Monitor',
      entityId: updated.id,
      metadata: { name: updated.name },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return mapMonitorToDto(updated);
  }

  async deleteMonitor(
    organizationId: string,
    monitorId: string,
    userId: string,
    meta: RequestMeta,
  ): Promise<{ deleted: true; id: string }> {
    const existing = await this.requireMonitor(organizationId, monitorId);

    await this.prisma.monitor.update({
      where: { id: existing.id },
      data: {
        deletedAt: new Date(),
        enabled: false,
        isPaused: true,
        status: MonitorStatus.PAUSED,
        nextRunAt: null,
      },
    });

    await this.queueService.removeMonitorSchedule(existing.id);

    await this.auditService.log({
      organizationId,
      userId,
      action: 'MONITOR_DELETED',
      entity: 'Monitor',
      entityId: existing.id,
      metadata: {
        name: existing.name,
        target: sanitizeTargetForLogs(existing.target),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { deleted: true, id: existing.id };
  }

  async getMonitorChecks(
    organizationId: string,
    monitorId: string,
    query: ListMonitorChecksQueryDto,
  ): Promise<{ checks: MonitorCheckResultDto[]; meta: PaginationMeta }> {
    await this.requireMonitor(organizationId, monitorId);

    const where: Prisma.MonitorCheckResultWhereInput = {
      organizationId,
      monitorId,
    };
    const skip = (query.page - 1) * query.limit;
    const tenantDb = this.prisma.forTenant(organizationId);

    const [records, total] = await Promise.all([
      tenantDb.monitorCheckResult.findMany({
        where,
        orderBy: { checkedAt: 'desc' },
        skip,
        take: query.limit,
      }),
      tenantDb.monitorCheckResult.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      checks: records.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        monitorId: row.monitorId,
        outcome: row.outcome as CheckOutcome,
        isUp: row.isUp,
        statusCode: row.statusCode,
        responseTimeMs: row.responseTimeMs,
        errorCode: row.errorCode,
        errorMessage: row.errorMessage,
        dnsLookupMs: row.dnsLookupMs,
        tcpConnectMs: row.tcpConnectMs,
        tlsHandshakeMs: row.tlsHandshakeMs,
        metadata: (row.metadata as Record<string, unknown> | null) ?? null,
        probeRegion: row.probeRegion,
        checkedAt: row.checkedAt.toISOString(),
      })),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
  }

  async getMonitorStats(
    organizationId: string,
    monitorId: string,
  ): Promise<MonitorSummaryStatsDto> {
    const monitor = await this.requireMonitor(organizationId, monitorId);
    const tenantDb = this.prisma.forTenant(organizationId);

    const [totalChecks, successfulChecks, agg] = await Promise.all([
      tenantDb.monitorCheckResult.count({ where: { monitorId, organizationId } }),
      tenantDb.monitorCheckResult.count({
        where: { monitorId, organizationId, isUp: true },
      }),
      tenantDb.monitorCheckResult.aggregate({
        where: { monitorId, organizationId },
        _avg: { responseTimeMs: true },
      }),
    ]);

    const failedChecks = totalChecks - successfulChecks;
    const uptimePercentage =
      totalChecks > 0 ? Number(((successfulChecks / totalChecks) * 100).toFixed(2)) : 100;

    return {
      monitorId,
      totalChecks,
      successfulChecks,
      failedChecks,
      currentStatus: monitor.status as SharedMonitorStatus,
      uptimePercentage,
      avgLatencyMs:
        agg._avg.responseTimeMs !== null
          ? Number(agg._avg.responseTimeMs.toFixed(2))
          : null,
      lastCheckedAt: monitor.lastCheckedAt ? monitor.lastCheckedAt.toISOString() : null,
    };
  }

  async getMonitorIncidents(
    organizationId: string,
    monitorId: string,
    query: ListIncidentsQueryDto,
  ): Promise<{ incidents: IncidentDto[]; meta: PaginationMeta }> {
    const monitor = await this.requireMonitor(organizationId, monitorId);
    const where: Prisma.IncidentWhereInput = {
      organizationId,
      monitorId,
      ...(query.status ? { status: query.status as IncidentStatus } : {}),
    };
    const skip = (query.page - 1) * query.limit;
    const tenantDb = this.prisma.forTenant(organizationId);

    const [records, total] = await Promise.all([
      tenantDb.incident.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
      tenantDb.incident.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      incidents: records.map((rec) =>
        mapIncidentToDto({ ...rec, monitor: { name: monitor.name } }),
      ),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
  }

  async testMonitorConfiguration(dto: TestMonitorDto): Promise<TestMonitorCheckResultDto> {
    // Enforce SSRF & scheme guards synchronously before executing probe
    await this.validateTargetOrThrow(dto.type, dto.target, dto.port ?? null);

    const result = await executeMonitorCheck({
      type: dto.type,
      target: dto.target,
      port: dto.port ?? null,
      timeoutMs: dto.timeoutMs,
      expectedStatusCodes: dto.expectedStatusCodes,
      followRedirects: dto.followRedirects,
      dnsRecordType: dto.dnsRecordType ?? undefined,
      expectedDnsValues: dto.expectedDnsValues,
      sslExpiryWarningDays: dto.sslExpiryWarningDays,
      maxHttpResponseBytes: this.config.maxHttpResponseBytes,
      allowPrivateNetworkTargets: this.config.allowPrivateNetworkTargets,
      dnsLookup: this.customDnsLookup,
    });

    return {
      type: dto.type,
      target: dto.target,
      outcome: result.outcome,
      isUp: result.isUp,
      statusCode: result.statusCode,
      responseTimeMs: result.responseTimeMs,
      errorCode: result.errorCode,
      errorMessage: result.errorMessage,
      dnsLookupMs: result.dnsLookupMs,
      tcpConnectMs: result.tcpConnectMs,
      tlsHandshakeMs: result.tlsHandshakeMs,
      metadata: result.metadata,
      checkedAt: result.checkedAt.toISOString(),
    };
  }

  async createDomainVerification(params: {
    organizationId: string;
    userId: string;
    dto: CreateDomainVerificationDto;
  }): Promise<VerifiedDomainDto> {
    const { organizationId, userId, dto } = params;
    const domain = dto.domain.trim().toLowerCase();
    const txtRecordName = `_watchtower.${domain}`;
    const token = `watchtower-verify-${crypto.randomBytes(16).toString('hex')}`;

    const record = await this.prisma.verifiedDomain.upsert({
      where: {
        organizationId_domain: {
          organizationId,
          domain,
        },
      },
      create: {
        organizationId,
        domain,
        txtRecordName,
        verificationToken: token,
        createdByUserId: userId,
        status: DomainVerificationStatus.PENDING,
      },
      update: {},
    });

    return {
      id: record.id,
      organizationId: record.organizationId,
      domain: record.domain,
      txtRecordName: record.txtRecordName,
      verificationToken: record.verificationToken,
      status: record.status as SharedDomainVerificationStatus,
      verifiedAt: record.verifiedAt ? record.verifiedAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
    };
  }

  async listVerifiedDomains(organizationId: string): Promise<VerifiedDomainDto[]> {
    const records = await this.prisma.forTenant(organizationId).verifiedDomain.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });

    return records.map((record) => ({
      id: record.id,
      organizationId: record.organizationId,
      domain: record.domain,
      txtRecordName: record.txtRecordName,
      verificationToken: record.verificationToken,
      status: record.status as SharedDomainVerificationStatus,
      verifiedAt: record.verifiedAt ? record.verifiedAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
    }));
  }

  async verifyDomainOwnership(
    organizationId: string,
    domainId: string,
  ): Promise<VerifiedDomainDto> {
    const record = await this.prisma.forTenant(organizationId).verifiedDomain.findFirst({
      where: { id: domainId, organizationId },
    });

    if (!record) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Domain verification record not found',
      });
    }

    let txtValues: string[] = [];
    try {
      const txtRows = await dns.resolveTxt(record.txtRecordName);
      txtValues = txtRows.map((chunks) => chunks.join(''));
    } catch {
      txtValues = [];
    }

    if (!txtValues.includes(record.verificationToken)) {
      throw new BadRequestException({
        code: ErrorCodes.DOMAIN_NOT_VERIFIED,
        message: `TXT record "${record.txtRecordName}" does not match expected token "${record.verificationToken}"`,
      });
    }

    const updated = await this.prisma.verifiedDomain.update({
      where: { id: record.id },
      data: {
        status: DomainVerificationStatus.VERIFIED,
        verifiedAt: new Date(),
      },
    });

    return {
      id: updated.id,
      organizationId: updated.organizationId,
      domain: updated.domain,
      txtRecordName: updated.txtRecordName,
      verificationToken: updated.verificationToken,
      status: updated.status as SharedDomainVerificationStatus,
      verifiedAt: updated.verifiedAt ? updated.verifiedAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async deleteVerifiedDomain(
    organizationId: string,
    domainId: string,
  ): Promise<{ deleted: true; id: string }> {
    const record = await this.prisma.forTenant(organizationId).verifiedDomain.findFirst({
      where: { id: domainId, organizationId },
    });
    if (!record) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Domain verification record not found',
      });
    }

    await this.prisma.verifiedDomain.delete({ where: { id: record.id } });
    return { deleted: true, id: record.id };
  }
}
