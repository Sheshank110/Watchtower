import {
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApplicationEnvironment,
  ApplicationHealthStatus,
  IncidentStatus,
  JobRunStatus,
  Prisma,
} from '@watchtower/database';
import { recordJobEventTransition } from '@watchtower/monitoring';
import {
  ApplicationDto,
  ApplicationEnvironment as SharedAppEnv,
  ApplicationHealthStatus as SharedAppHealth,
  ApplicationJobDto,
  ApplicationJobExecutionDto,
  CreatedApplicationDto,
  ErrorCodes,
  JobRunStatus as SharedJobRunStatus,
  PaginationMeta,
} from '@watchtower/shared';
import {
  ApplicationHeartbeatDto,
  ApplicationJobEventDto,
  CreateApplicationDto,
  CreateApplicationJobDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../billing/entitlements.service';
import {
  constantTimeEquals,
  generateBase62,
  sha256Hash,
} from '../common/utils/crypto.util';
import { PrismaService } from '../database/prisma.service';

export interface AppAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapApplicationDto(row: {
  id: string;
  organizationId: string;
  name: string;
  environment: string;
  version: string | null;
  healthStatus: string;
  apiKeyPrefix: string;
  heartbeatIntervalSeconds: number;
  failureThreshold: number;
  missedHeartbeatCount: number;
  uptimePercent: number;
  lastHeartbeatAt: Date | null;
  metadataJson: unknown;
  createdAt: Date;
  updatedAt: Date;
}): ApplicationDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    environment: row.environment as SharedAppEnv,
    version: row.version,
    healthStatus: row.healthStatus as SharedAppHealth,
    apiKeyPrefix: row.apiKeyPrefix,
    heartbeatIntervalSeconds: row.heartbeatIntervalSeconds,
    failureThreshold: row.failureThreshold,
    missedHeartbeatCount: row.missedHeartbeatCount,
    uptimePercent: row.uptimePercent,
    lastHeartbeatAt: row.lastHeartbeatAt ? row.lastHeartbeatAt.toISOString() : null,
    metadata:
      row.metadataJson && typeof row.metadataJson === 'object'
        ? (row.metadataJson as Record<string, unknown>)
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapJobDto(row: {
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
  status: string;
  lastStartedAt: Date | null;
  lastCompletedAt: Date | null;
  lastFailedAt: Date | null;
  lastDurationMs: number | null;
  createdAt: Date;
}): ApplicationJobDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    applicationId: row.applicationId,
    jobKey: row.jobKey,
    name: row.name,
    category: row.category,
    expectedIntervalSeconds: row.expectedIntervalSeconds,
    maxDurationMs: row.maxDurationMs,
    failureThreshold: row.failureThreshold,
    consecutiveFailures: row.consecutiveFailures,
    status: row.status as SharedJobRunStatus,
    lastStartedAt: row.lastStartedAt ? row.lastStartedAt.toISOString() : null,
    lastCompletedAt: row.lastCompletedAt ? row.lastCompletedAt.toISOString() : null,
    lastFailedAt: row.lastFailedAt ? row.lastFailedAt.toISOString() : null,
    lastDurationMs: row.lastDurationMs,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional()
    private readonly entitlements?: EntitlementsService,
  ) {}

  async createApplication(params: {
    organizationId: string;
    userId: string;
    dto: CreateApplicationDto;
    meta: AppAuditMeta;
  }): Promise<CreatedApplicationDto> {
    const { organizationId, userId, dto, meta } = params;
    await this.entitlements?.assertQuotaAvailable(organizationId, 'application');
    const rawApiKey = `wt_app_${generateBase62(40)}`;
    const apiKeyPrefix = rawApiKey.slice(0, 16);
    const apiKeyHash = sha256Hash(rawApiKey);

    const created = await this.prisma.forTenant(organizationId).application.create({
      data: {
        organizationId,
        name: dto.name,
        environment: dto.environment as ApplicationEnvironment,
        version: dto.version ?? null,
        healthStatus: ApplicationHealthStatus.PENDING,
        apiKeyPrefix,
        apiKeyHash,
        heartbeatIntervalSeconds: dto.heartbeatIntervalSeconds,
        failureThreshold: dto.failureThreshold,
        metadataJson: (dto.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'APPLICATION_CREATED',
      entity: 'Application',
      entityId: created.id,
      metadata: {
        name: created.name,
        environment: created.environment,
        apiKeyPrefix,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      application: mapApplicationDto(created),
      rawApiKey,
    };
  }

  async listApplications(
    organizationId: string,
    page = 1,
    limit = 25,
  ): Promise<{ applications: ApplicationDto[]; meta: PaginationMeta }> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const where: Prisma.ApplicationWhereInput = { organizationId, deletedAt: null };
    const skip = (page - 1) * limit;

    const [rows, total] = await Promise.all([
      tenantDb.application.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      tenantDb.application.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      applications: rows.map(mapApplicationDto),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async getApplicationDetail(organizationId: string, applicationId: string) {
    const app = await this.prisma.forTenant(organizationId).application.findFirst({
      where: { id: applicationId, organizationId, deletedAt: null },
    });

    if (!app) {
      throw new NotFoundException({
        code: ErrorCodes.APPLICATION_NOT_FOUND,
        message: 'Application not found in this organization',
      });
    }

    const [jobs, recentHeartbeats, executions, incidents] = await Promise.all([
      this.prisma.applicationJob.findMany({
        where: { applicationId: app.id, organizationId },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.applicationHeartbeat.findMany({
        where: { applicationId: app.id, organizationId },
        orderBy: { reportedAt: 'desc' },
        take: 15,
      }),
      this.prisma.applicationJobExecution.findMany({
        where: { organizationId, job: { applicationId: app.id } },
        orderBy: { startedAt: 'desc' },
        take: 25,
      }),
      this.prisma.incident.findMany({
        where: { applicationId: app.id, organizationId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    return {
      application: mapApplicationDto(app),
      jobs: jobs.map(mapJobDto),
      recentHeartbeats: recentHeartbeats.map((hb) => ({
        id: hb.id,
        status: hb.status,
        version: hb.version,
        reportedAt: hb.reportedAt.toISOString(),
      })),
      recentExecutions: executions.map(
        (ex): ApplicationJobExecutionDto => ({
          id: ex.id,
          jobId: ex.jobId,
          status: ex.status as SharedJobRunStatus,
          durationMs: ex.durationMs,
          errorMessage: ex.errorMessage,
          metadata:
            ex.metadataJson && typeof ex.metadataJson === 'object'
              ? (ex.metadataJson as Record<string, unknown>)
              : null,
          startedAt: ex.startedAt.toISOString(),
          finishedAt: ex.finishedAt ? ex.finishedAt.toISOString() : null,
        }),
      ),
      incidents: incidents.map((i) => ({
        id: i.id,
        title: i.title,
        status: i.status,
        severity: i.severity,
        reason: i.rootCauseSummary,
        startedAt: i.startedAt.toISOString(),
        resolvedAt: i.resolvedAt ? i.resolvedAt.toISOString() : null,
      })),
    };
  }

  async deleteApplication(params: {
    organizationId: string;
    applicationId: string;
    userId: string;
    meta: AppAuditMeta;
  }): Promise<{ deleted: true; id: string }> {
    const app = await this.prisma.forTenant(params.organizationId).application.findFirst({
      where: {
        id: params.applicationId,
        organizationId: params.organizationId,
        deletedAt: null,
      },
    });
    if (!app) {
      throw new NotFoundException({
        code: ErrorCodes.APPLICATION_NOT_FOUND,
        message: 'Application not found in this organization',
      });
    }

    await this.prisma.application.update({
      where: { id: app.id },
      data: { deletedAt: new Date() },
    });

    await this.auditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: 'APPLICATION_DELETED',
      entity: 'Application',
      entityId: app.id,
      metadata: { name: app.name },
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    return { deleted: true, id: app.id };
  }

  private async verifyApplicationCredential(applicationId: string, rawKey?: string) {
    if (!rawKey) {
      throw new UnauthorizedException({
        code: ErrorCodes.APPLICATION_AUTH_INVALID,
        message: 'Missing X-Application-Key credential header',
      });
    }

    const presentedHash = sha256Hash(rawKey.trim());
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
    });

    if (
      !app ||
      app.deletedAt ||
      !constantTimeEquals(app.apiKeyHash, presentedHash)
    ) {
      throw new UnauthorizedException({
        code: ErrorCodes.APPLICATION_AUTH_INVALID,
        message: 'Invalid application credentials',
      });
    }

    return app;
  }

  async recordHeartbeat(params: {
    applicationId: string;
    rawKey?: string;
    dto: ApplicationHeartbeatDto;
    ipAddress?: string;
  }) {
    const app = await this.verifyApplicationCredential(
      params.applicationId,
      params.rawKey,
    );
    const reportedAt = params.dto.timestamp
      ? new Date(params.dto.timestamp)
      : new Date();
    const nextStatus = params.dto.status as ApplicationHealthStatus;

    return this.prisma.$transaction(async (tx) => {
      await tx.applicationHeartbeat.create({
        data: {
          organizationId: app.organizationId,
          applicationId: app.id,
          status: nextStatus,
          version: params.dto.version ?? app.version,
          metadataJson: (params.dto.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          ipAddress: params.ipAddress ?? null,
          reportedAt,
        },
      });

      const updated = await tx.application.update({
        where: { id: app.id },
        data: {
          healthStatus: nextStatus,
          version: params.dto.version ?? app.version,
          lastHeartbeatAt: reportedAt,
          missedHeartbeatCount: 0,
        },
      });

      if (nextStatus === ApplicationHealthStatus.HEALTHY) {
        const openIncidents = await tx.incident.findMany({
          where: {
            applicationId: app.id,
            title: `${app.name} application heartbeat missed`,
            status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
          },
        });
        for (const inc of openIncidents) {
          await tx.incident.update({
            where: { id: inc.id },
            data: { status: IncidentStatus.RESOLVED, resolvedAt: reportedAt },
          });
          await tx.incidentEvent.create({
            data: {
              incidentId: inc.id,
              eventType: 'APPLICATION_RECOVERED',
              message: `Application "${app.name}" resumed healthy heartbeats`,
            },
          });
        }
      }

      return {
        accepted: true,
        application: mapApplicationDto(updated),
      };
    });
  }

  async registerJob(params: {
    applicationId: string;
    rawKey?: string;
    dto: CreateApplicationJobDto;
  }): Promise<ApplicationJobDto> {
    const app = await this.verifyApplicationCredential(
      params.applicationId,
      params.rawKey,
    );

    const job = await this.prisma.applicationJob.upsert({
      where: {
        applicationId_jobKey: {
          applicationId: app.id,
          jobKey: params.dto.jobKey,
        },
      },
      create: {
        organizationId: app.organizationId,
        applicationId: app.id,
        jobKey: params.dto.jobKey,
        name: params.dto.name,
        category: params.dto.category,
        expectedIntervalSeconds: params.dto.expectedIntervalSeconds ?? null,
        maxDurationMs: params.dto.maxDurationMs ?? null,
        failureThreshold: params.dto.failureThreshold,
      },
      update: {
        name: params.dto.name,
        category: params.dto.category,
        expectedIntervalSeconds: params.dto.expectedIntervalSeconds ?? null,
        maxDurationMs: params.dto.maxDurationMs ?? null,
        failureThreshold: params.dto.failureThreshold,
      },
    });

    return mapJobDto(job);
  }

  async recordJobEvent(params: {
    applicationId: string;
    rawKey?: string;
    dto: ApplicationJobEventDto;
  }) {
    const app = await this.verifyApplicationCredential(
      params.applicationId,
      params.rawKey,
    );
    const occurredAt = params.dto.timestamp
      ? new Date(params.dto.timestamp)
      : new Date();

    const { job, execution } = await recordJobEventTransition(this.prisma, {
      organizationId: app.organizationId,
      applicationId: app.id,
      applicationName: app.name,
      jobKey: params.dto.jobKey,
      status: params.dto.status as JobRunStatus,
      durationMs: params.dto.durationMs ?? null,
      errorMessage: params.dto.errorMessage ?? null,
      metadata: params.dto.metadata,
      occurredAt,
    });

    return {
      accepted: true,
      job: mapJobDto(job),
      executionId: execution.id,
    };
  }
}
