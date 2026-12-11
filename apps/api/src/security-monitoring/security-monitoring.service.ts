import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  SecurityEventCategory,
  SecuritySeverity,
} from '@watchtower/database';
import {
  ensureDefaultSecurityRules,
  ingestSecurityEventAndEvaluateRules,
} from '@watchtower/monitoring';
import {
  ErrorCodes,
  IncidentStatus,
  PaginationMeta,
  SecurityDetectionDto,
  SecurityDetectionRuleDto,
  SecurityEventCategory as SharedSecCategory,
  SecurityEventDto,
  SecurityEventStatus as SharedSecStatus,
  SecuritySeverity as SharedSecSeverity,
} from '@watchtower/shared';
import {
  CreateSecurityRuleDto,
  IngestSecurityEventDto,
  UpdateSecurityRuleDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';

export interface SecurityAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapEventDto(row: {
  id: string;
  organizationId: string;
  agentId: string | null;
  relatedUserId: string | null;
  source: string;
  category: string;
  eventType: string;
  severity: string;
  rawMessage: string;
  sourceIp: string | null;
  processingStatus: string;
  metadata: unknown;
  occurredAt: Date;
  createdAt: Date;
}): SecurityEventDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    agentId: row.agentId,
    relatedUserId: row.relatedUserId,
    source: row.source,
    category: row.category as SharedSecCategory,
    eventType: row.eventType,
    severity: row.severity as SharedSecSeverity,
    description: row.rawMessage,
    sourceIp: row.sourceIp,
    processingStatus: row.processingStatus as SharedSecStatus,
    metadata:
      row.metadata && typeof row.metadata === 'object'
        ? (row.metadata as Record<string, unknown>)
        : null,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function mapRuleDto(row: {
  id: string;
  organizationId: string;
  ruleKey: string;
  name: string;
  description: string;
  enabled: boolean;
  category: string;
  severity: string;
  threshold: number;
  windowSeconds: number;
  cooldownSeconds: number;
  conditionsJson: unknown;
  lastTriggeredAt: Date | null;
  createdAt: Date;
}): SecurityDetectionRuleDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    ruleKey: row.ruleKey,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    category: row.category as SharedSecCategory,
    severity: row.severity as SharedSecSeverity,
    threshold: row.threshold,
    windowSeconds: row.windowSeconds,
    cooldownSeconds: row.cooldownSeconds,
    conditions:
      row.conditionsJson && typeof row.conditionsJson === 'object'
        ? (row.conditionsJson as Record<string, unknown>)
        : {},
    lastTriggeredAt: row.lastTriggeredAt
      ? row.lastTriggeredAt.toISOString()
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class SecurityMonitoringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async ingestEvent(params: {
    organizationId: string;
    dto: IngestSecurityEventDto;
    fallbackSourceIp?: string;
  }) {
    await ensureDefaultSecurityRules(this.prisma, params.organizationId);

    const { event, deduplicated, triggeredDetections } =
      await ingestSecurityEventAndEvaluateRules(this.prisma, {
        organizationId: params.organizationId,
        source: params.dto.source,
        category: params.dto.category as SecurityEventCategory,
        eventType: params.dto.eventType,
        severity: params.dto.severity as SecuritySeverity,
        description: params.dto.description,
        sourceIp: params.dto.sourceIp ?? params.fallbackSourceIp ?? null,
        agentId: params.dto.agentId ?? null,
        relatedUserId: params.dto.relatedUserId ?? null,
        dedupeKey: params.dto.dedupeKey ?? null,
        occurredAt: params.dto.occurredAt
          ? new Date(params.dto.occurredAt)
          : new Date(),
        metadata: params.dto.metadata ?? null,
      });

    return {
      event: mapEventDto(event),
      deduplicated,
      triggeredDetections,
    };
  }

  async listEvents(
    organizationId: string,
    page = 1,
    limit = 25,
    category?: SharedSecCategory,
  ): Promise<{ events: SecurityEventDto[]; meta: PaginationMeta }> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const where: Prisma.SecurityEventWhereInput = {
      organizationId,
      ...(category ? { category: category as SecurityEventCategory } : {}),
    };
    const skip = (page - 1) * limit;

    const [rows, total] = await Promise.all([
      tenantDb.securityEvent.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip,
        take: limit,
      }),
      tenantDb.securityEvent.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      events: rows.map(mapEventDto),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async listRules(organizationId: string): Promise<SecurityDetectionRuleDto[]> {
    await ensureDefaultSecurityRules(this.prisma, organizationId);
    const rules = await this.prisma.forTenant(organizationId).securityDetectionRule.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
    });
    return rules.map(mapRuleDto);
  }

  async createRule(params: {
    organizationId: string;
    userId: string;
    dto: CreateSecurityRuleDto;
    meta: SecurityAuditMeta;
  }): Promise<SecurityDetectionRuleDto> {
    const created = await this.prisma.forTenant(params.organizationId).securityDetectionRule.create({
      data: {
        organizationId: params.organizationId,
        ruleKey: params.dto.ruleKey,
        name: params.dto.name,
        description: params.dto.description,
        enabled: params.dto.enabled,
        category: params.dto.category as SecurityEventCategory,
        severity: params.dto.severity as SecuritySeverity,
        threshold: params.dto.threshold,
        windowSeconds: params.dto.windowSeconds,
        cooldownSeconds: params.dto.cooldownSeconds,
        conditionsJson: params.dto.conditions as Prisma.InputJsonValue,
      },
    });

    await this.auditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: 'SECURITY_RULE_CREATED',
      entity: 'SecurityDetectionRule',
      entityId: created.id,
      metadata: { ruleKey: created.ruleKey, threshold: created.threshold },
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    return mapRuleDto(created);
  }

  async updateRule(params: {
    organizationId: string;
    ruleId: string;
    userId: string;
    dto: UpdateSecurityRuleDto;
    meta: SecurityAuditMeta;
  }): Promise<SecurityDetectionRuleDto> {
    const existing = await this.prisma
      .forTenant(params.organizationId)
      .securityDetectionRule.findFirst({
        where: { id: params.ruleId, organizationId: params.organizationId },
      });

    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.SECURITY_RULE_NOT_FOUND,
        message: 'Security detection rule not found in this organization',
      });
    }

    const updated = await this.prisma.securityDetectionRule.update({
      where: { id: existing.id },
      data: {
        ...(params.dto.name !== undefined ? { name: params.dto.name } : {}),
        ...(params.dto.description !== undefined
          ? { description: params.dto.description }
          : {}),
        ...(params.dto.enabled !== undefined ? { enabled: params.dto.enabled } : {}),
        ...(params.dto.category !== undefined
          ? { category: params.dto.category as SecurityEventCategory }
          : {}),
        ...(params.dto.severity !== undefined
          ? { severity: params.dto.severity as SecuritySeverity }
          : {}),
        ...(params.dto.threshold !== undefined
          ? { threshold: params.dto.threshold }
          : {}),
        ...(params.dto.windowSeconds !== undefined
          ? { windowSeconds: params.dto.windowSeconds }
          : {}),
        ...(params.dto.cooldownSeconds !== undefined
          ? { cooldownSeconds: params.dto.cooldownSeconds }
          : {}),
        ...(params.dto.conditions !== undefined
          ? { conditionsJson: params.dto.conditions as Prisma.InputJsonValue }
          : {}),
      },
    });

    await this.auditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: 'SECURITY_RULE_UPDATED',
      entity: 'SecurityDetectionRule',
      entityId: updated.id,
      metadata: {
        ruleKey: updated.ruleKey,
        enabled: updated.enabled,
        threshold: updated.threshold,
      },
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    return mapRuleDto(updated);
  }

  async listDetections(organizationId: string): Promise<SecurityDetectionDto[]> {
    const rows = await this.prisma.forTenant(organizationId).securityDetection.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { rule: { select: { name: true } } },
    });

    return rows.map((d) => ({
      id: d.id,
      organizationId: d.organizationId,
      ruleId: d.ruleId,
      ruleName: d.rule.name,
      title: d.title,
      severity: d.severity as SharedSecSeverity,
      status: d.status as IncidentStatus,
      eventCount: d.eventCount,
      lastEventAt: d.lastEventAt.toISOString(),
      resolvedAt: d.resolvedAt ? d.resolvedAt.toISOString() : null,
      createdAt: d.createdAt.toISOString(),
    }));
  }
}
