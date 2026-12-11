import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  IncidentSeverity,
  IncidentStatus,
  IntegrationCategory,
  IntegrationHealthStatus,
  Prisma,
} from '@watchtower/database';
import {
  decryptSecret,
  encryptSecret,
  isProhibitedIpAddress,
  runExternalIntegrationAction,
} from '@watchtower/monitoring';
import {
  ErrorCodes,
  IntegrationCategory as SharedIntegrationCategory,
  IntegrationDto,
  IntegrationExecutionDto,
  IntegrationHealthStatus as SharedIntegrationHealth,
  PaginationMeta,
} from '@watchtower/shared';
import { CreateIntegrationDto } from '@watchtower/validators';
import * as dns from 'dns/promises';
import { AuditService } from '../audit/audit.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';

export interface IntegrationAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapIntegrationDto(row: {
  id: string;
  organizationId: string;
  vendor: string;
  name: string;
  category: string;
  authMethod: string;
  enabled: boolean;
  isTestFixture: boolean;
  healthStatus: string;
  configJson: unknown;
  lastSyncAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}): IntegrationDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    vendor: row.vendor,
    name: row.name,
    category: row.category as SharedIntegrationCategory,
    authMethod: row.authMethod,
    enabled: row.enabled,
    isTestFixture: row.isTestFixture,
    healthStatus: row.healthStatus as SharedIntegrationHealth,
    config:
      row.configJson && typeof row.configJson === 'object'
        ? (row.configJson as Record<string, unknown>)
        : {},
    lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapExecutionDto(row: {
  id: string;
  integrationId: string;
  action: string;
  status: string;
  durationMs: number;
  summary: string | null;
  errorMessage: string | null;
  executedAt: Date;
}): IntegrationExecutionDto {
  return {
    id: row.id,
    integrationId: row.integrationId,
    action: row.action,
    status: row.status,
    durationMs: row.durationMs,
    summary: row.summary,
    errorMessage: row.errorMessage,
    executedAt: row.executedAt.toISOString(),
  };
}

@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
  ) {}

  private async validateConfigUrlIfPresent(cfg: Record<string, unknown>): Promise<void> {
    const rawUrl = cfg.healthUrl ?? cfg.endpointUrl;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new BadRequestException({
        code: ErrorCodes.TARGET_VALIDATION_FAILED,
        message: 'Invalid integration healthUrl.',
      });
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException({
        code: ErrorCodes.TARGET_VALIDATION_FAILED,
        message: 'Integration healthUrl must use http:// or https://.',
      });
    }

    if (parsed.username || parsed.password) {
      throw new BadRequestException({
        code: ErrorCodes.TARGET_VALIDATION_FAILED,
        message: 'Embedded credentials inside URL are forbidden.',
      });
    }

    if (!this.config.allowPrivateNetworkTargets) {
      if (isProhibitedIpAddress(parsed.hostname)) {
        throw new BadRequestException({
          code: ErrorCodes.TARGET_VALIDATION_FAILED,
          message: 'Private/loopback integration endpoint addresses are prohibited by SSRF policy.',
        });
      }
      try {
        const resolved = await dns.lookup(parsed.hostname, { all: true });
        if (resolved.some((r) => isProhibitedIpAddress(r.address))) {
          throw new BadRequestException({
            code: ErrorCodes.TARGET_VALIDATION_FAILED,
            message: 'Resolved integration endpoint address violates SSRF policy.',
          });
        }
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
      }
    }
  }

  async createIntegration(params: {
    organizationId: string;
    userId: string;
    dto: CreateIntegrationDto;
    meta?: IntegrationAuditMeta;
  }): Promise<IntegrationDto> {
    await this.validateConfigUrlIfPresent(params.dto.config);

    const credentialEnc =
      params.dto.credentialSecret && params.dto.credentialSecret.length > 0
        ? encryptSecret(params.dto.credentialSecret, this.config.encryptionKey)
        : null;

    const tenantDb = this.prisma.forTenant(params.organizationId);

    const created = await tenantDb.$transaction(async (tx) => {
      const row = await tx.integration.create({
        data: {
          organizationId: params.organizationId,
          vendor: params.dto.vendor,
          name: params.dto.name,
          category: params.dto.category as unknown as IntegrationCategory,
          authMethod: params.dto.authMethod,
          configJson: params.dto.config as Prisma.InputJsonValue,
          credentialEnc,
          enabled: params.dto.enabled,
          isTestFixture: params.dto.isTestFixture,
          healthStatus: IntegrationHealthStatus.UNVERIFIED,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'INTEGRATION_CREATED',
          entity: 'Integration',
          entityId: row.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: {
            vendor: row.vendor,
            category: row.category,
            isTestFixture: row.isTestFixture,
            hasCredential: Boolean(credentialEnc),
          },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return row;
    });

    return mapIntegrationDto(created);
  }

  async listIntegrations(
    organizationId: string,
    page = 1,
    limit = 20,
  ): Promise<{ integrations: IntegrationDto[]; meta: PaginationMeta }> {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));

    const where: Prisma.IntegrationWhereInput = {
      organizationId,
      deletedAt: null,
    };

    const [total, rows] = await Promise.all([
      this.prisma.integration.count({ where }),
      this.prisma.integration.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
    ]);

    return {
      integrations: rows.map(mapIntegrationDto),
      meta: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        hasMore: safePage * safeLimit < total,
      },
    };
  }

  async getIntegrationDetail(organizationId: string, integrationId: string) {
    const row = await this.prisma.integration.findFirst({
      where: {
        id: integrationId,
        organizationId,
        deletedAt: null,
      },
    });
    if (!row) {
      throw new NotFoundException({
        code: ErrorCodes.INTEGRATION_NOT_FOUND,
        message: 'Integration not found.',
      });
    }

    const [executions, incidents] = await Promise.all([
      this.prisma.integrationExecution.findMany({
        where: { integrationId: row.id, organizationId },
        orderBy: { executedAt: 'desc' },
        take: 30,
      }),
      this.prisma.incident.findMany({
        where: { integrationId: row.id, organizationId },
        orderBy: { startedAt: 'desc' },
        take: 20,
      }),
    ]);

    return {
      integration: mapIntegrationDto(row),
      hasCredential: Boolean(row.credentialEnc),
      executions: executions.map(mapExecutionDto),
      incidents: incidents.map((i) => ({
        id: i.id,
        title: i.title,
        status: i.status,
        severity: i.severity,
        reason: i.rootCauseSummary,
        startedAt: i.startedAt.toISOString(),
        lastObservedAt: i.lastObservedAt.toISOString(),
        resolvedAt: i.resolvedAt ? i.resolvedAt.toISOString() : null,
      })),
    };
  }

  async runIntegrationAction(params: {
    organizationId: string;
    integrationId: string;
    userId: string;
    action: 'test' | 'sync';
    meta?: IntegrationAuditMeta;
  }) {
    const row = await this.prisma.integration.findFirst({
      where: {
        id: params.integrationId,
        organizationId: params.organizationId,
        deletedAt: null,
      },
    });
    if (!row) {
      throw new NotFoundException({
        code: ErrorCodes.INTEGRATION_NOT_FOUND,
        message: 'Integration not found.',
      });
    }

    if (!row.enabled && params.action === 'sync') {
      throw new BadRequestException({
        code: ErrorCodes.INTEGRATION_TEST_FAILED,
        message: 'Cannot synchronize a disabled integration.',
      });
    }

    // Decrypt stored secret strictly server-side if present
    const _decryptedCredential = row.credentialEnc
      ? decryptSecret(row.credentialEnc, this.config.encryptionKey)
      : null;
    void _decryptedCredential;

    const rawConfig =
      row.configJson && typeof row.configJson === 'object'
        ? (row.configJson as Record<string, unknown>)
        : {};
    const configObj = {
      ...rawConfig,
      healthUrl: rawConfig.healthUrl ?? rawConfig.endpointUrl,
    };

    const result = await runExternalIntegrationAction(params.action, {
      integrationId: row.id,
      vendor: row.vendor,
      category: row.category as unknown as SharedIntegrationCategory,
      isTestFixture: row.isTestFixture,
      config: configObj,
      allowPrivateNetworkTargets: this.config.allowPrivateNetworkTargets,
    });

    const now = new Date();
    const nextHealth = result.healthStatus as unknown as IntegrationHealthStatus;

    const updated = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const execution = await tx.integrationExecution.create({
        data: {
          organizationId: params.organizationId,
          integrationId: row.id,
          action: params.action,
          status: result.ok ? 'SUCCESS' : 'FAILED',
          durationMs: result.durationMs,
          summary: result.summary,
          errorMessage: result.errorMessage,
          executedAt: now,
        },
      });

      const savedIntegration = await tx.integration.update({
        where: { id: row.id },
        data: {
          healthStatus: nextHealth,
          lastSyncAt: result.ok ? now : row.lastSyncAt,
          lastError: result.ok ? null : result.errorMessage,
        },
      });

      const openIncident = await tx.incident.findFirst({
        where: {
          organizationId: params.organizationId,
          integrationId: row.id,
          status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
        },
      });

      if (!result.ok) {
        if (!openIncident) {
          const incident = await tx.incident.create({
            data: {
              organizationId: params.organizationId,
              integrationId: row.id,
              title: `Integration "${row.name}" (${row.vendor}) failed ${params.action}`,
              severity: IncidentSeverity.ERROR,
              status: IncidentStatus.OPEN,
              rootCauseSummary: result.errorMessage ?? 'Integration adapter check failed',
              startedAt: now,
              lastObservedAt: now,
            },
          });

          await tx.incidentEvent.create({
            data: {
              incidentId: incident.id,
              eventType: 'INTEGRATION_FAILED',
              message: result.errorMessage ?? 'Integration adapter error',
            },
          });
        } else {
          await tx.incident.update({
            where: { id: openIncident.id },
            data: {
              lastObservedAt: now,
              rootCauseSummary: result.errorMessage ?? openIncident.rootCauseSummary,
            },
          });
        }
      } else if (openIncident) {
        await tx.incident.update({
          where: { id: openIncident.id },
          data: {
            status: IncidentStatus.RESOLVED,
            resolvedAt: now,
            lastObservedAt: now,
          },
        });

        await tx.incidentEvent.create({
          data: {
            incidentId: openIncident.id,
            eventType: 'INTEGRATION_RECOVERED',
            message: `Integration "${row.name}" recovered`,
          },
        });
      }

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: `INTEGRATION_${params.action.toUpperCase()}`,
          entity: 'Integration',
          entityId: row.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: {
            success: result.ok,
            durationMs: result.durationMs,
            isTestFixture: row.isTestFixture,
          },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return { integration: savedIntegration, execution };
    });

    return {
      result,
      integration: mapIntegrationDto(updated.integration),
      execution: mapExecutionDto(updated.execution),
    };
  }

  async deleteIntegration(params: {
    organizationId: string;
    integrationId: string;
    userId: string;
    meta?: IntegrationAuditMeta;
  }) {
    const existing = await this.prisma.integration.findFirst({
      where: {
        id: params.integrationId,
        organizationId: params.organizationId,
        deletedAt: null,
      },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.INTEGRATION_NOT_FOUND,
        message: 'Integration not found.',
      });
    }

    await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      await tx.integration.update({
        where: { id: existing.id },
        data: {
          enabled: false,
          healthStatus: IntegrationHealthStatus.DISABLED,
          credentialEnc: null,
          deletedAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'INTEGRATION_REVOKED',
          entity: 'Integration',
          entityId: existing.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx as unknown as Prisma.TransactionClient,
      );
    });

    return { revoked: true, integrationId: existing.id };
  }
}
