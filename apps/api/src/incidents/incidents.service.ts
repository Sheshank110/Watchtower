import { Injectable, NotFoundException } from '@nestjs/common';
import { IncidentStatus, Prisma } from '@watchtower/database';
import {
  ErrorCodes,
  IncidentDto,
  IncidentSeverity,
  IncidentStatus as SharedIncidentStatus,
  PaginationMeta,
} from '@watchtower/shared';
import { ListIncidentsQueryDto } from '@watchtower/validators';
import { PrismaService } from '../database/prisma.service';

export interface IncidentEventDto {
  id: string;
  incidentId: string;
  eventType: string;
  message: string;
  createdAt: string;
}

export interface IncidentDetailDto extends IncidentDto {
  events: IncidentEventDto[];
}

export function mapIncidentToDto(record: {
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
  monitor?: { name: string } | null;
}): IncidentDto {
  return {
    id: record.id,
    organizationId: record.organizationId,
    monitorId: record.monitorId,
    monitorName: record.monitor?.name ?? null,
    title: record.title,
    reason: record.rootCauseSummary,
    severity: record.severity as IncidentSeverity,
    status: record.status as SharedIncidentStatus,
    triggerCheckId: record.triggerCheckId,
    startedAt: record.startedAt.toISOString(),
    lastObservedAt: record.lastObservedAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
    acknowledgedAt: record.acknowledgedAt ? record.acknowledgedAt.toISOString() : null,
    resolvedAt: record.resolvedAt ? record.resolvedAt.toISOString() : null,
  };
}

@Injectable()
export class IncidentsService {
  constructor(private readonly prisma: PrismaService) {}

  async listOrganizationIncidents(
    organizationId: string,
    query: ListIncidentsQueryDto,
  ): Promise<{ incidents: IncidentDto[]; meta: PaginationMeta }> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const where: Prisma.IncidentWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status as IncidentStatus } : {}),
      ...(query.monitorId ? { monitorId: query.monitorId } : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      tenantDb.incident.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          monitor: { select: { name: true } },
        },
      }),
      tenantDb.incident.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      incidents: records.map(mapIncidentToDto),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
  }

  async getIncident(organizationId: string, incidentId: string): Promise<IncidentDetailDto> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const incident = await tenantDb.incident.findFirst({
      where: { id: incidentId, organizationId },
      include: {
        monitor: { select: { name: true } },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!incident) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Incident not found in this organization',
      });
    }

    return {
      ...mapIncidentToDto(incident),
      events: incident.events.map((event) => ({
        id: event.id,
        incidentId: event.incidentId,
        eventType: event.eventType,
        message: event.message,
        createdAt: event.createdAt.toISOString(),
      })),
    };
  }
}
