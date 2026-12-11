import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  IncidentSeverity,
  IncidentStatus,
  Prisma,
} from '@watchtower/database';
import {
  ErrorCodes,
  IncidentDto,
  IncidentNoteDto,
  IncidentSeverity as SharedIncidentSeverity,
  IncidentSource,
  IncidentStatus as SharedIncidentStatus,
  PaginationMeta,
} from '@watchtower/shared';
import {
  CreateIncidentNoteDto,
  ListPhase6IncidentsQueryDto,
  UpdateIncidentDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { EventsGateway } from '../events/events.gateway';

export interface IncidentAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

export interface IncidentEventDto {
  id: string;
  incidentId: string;
  eventType: string;
  message: string;
  createdAt: string;
}

export interface IncidentDetailDto extends IncidentDto {
  events: IncidentEventDto[];
  notes: IncidentNoteDto[];
  relatedChecks: Array<{
    id: string;
    outcome: string;
    responseTimeMs: number;
    statusCode: number | null;
    checkedAt: string;
  }>;
}

export function mapIncidentToDto(record: {
  id: string;
  organizationId: string;
  monitorId: string | null;
  agentId?: string | null;
  applicationId?: string | null;
  networkDeviceId?: string | null;
  iotDeviceId?: string | null;
  integrationId?: string | null;
  source?: string;
  title: string;
  description?: string | null;
  severity: string;
  status: string;
  rootCauseSummary: string | null;
  resolutionNotes?: string | null;
  assignedToUserId?: string | null;
  assignedTo?: { fullName: string } | null;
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
    agentId: record.agentId ?? null,
    applicationId: record.applicationId ?? null,
    networkDeviceId: record.networkDeviceId ?? null,
    iotDeviceId: record.iotDeviceId ?? null,
    integrationId: record.integrationId ?? null,
    source: (record.source as IncidentSource) ?? IncidentSource.MONITOR,
    title: record.title,
    description: record.description ?? null,
    reason: record.rootCauseSummary,
    resolutionNotes: record.resolutionNotes ?? null,
    assignedToUserId: record.assignedToUserId ?? null,
    assignedToName: record.assignedTo?.fullName ?? null,
    severity: record.severity as SharedIncidentSeverity,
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly eventsGateway?: EventsGateway,
  ) {}

  async listOrganizationIncidents(
    organizationId: string,
    query: ListPhase6IncidentsQueryDto,
  ): Promise<{ incidents: IncidentDto[]; meta: PaginationMeta }> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const where: Prisma.IncidentWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status as unknown as IncidentStatus } : {}),
      ...(query.severity
        ? { severity: query.severity as unknown as IncidentSeverity }
        : {}),
      ...(query.source ? { source: query.source as never } : {}),
      ...(query.monitorId ? { monitorId: query.monitorId } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              {
                rootCauseSummary: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.IncidentOrderByWithRelationInput = {
      [query.sortBy ?? 'createdAt']: query.sortDir ?? 'desc',
    };

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      tenantDb.incident.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        include: {
          monitor: { select: { name: true } },
          assignedTo: { select: { fullName: true } },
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

  async getIncident(
    organizationId: string,
    incidentId: string,
  ): Promise<IncidentDetailDto> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const incident = await tenantDb.incident.findFirst({
      where: { id: incidentId, organizationId },
      include: {
        monitor: { select: { name: true } },
        assignedTo: { select: { fullName: true } },
        events: { orderBy: { createdAt: 'asc' } },
        notes: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { fullName: true } } },
        },
      },
    });

    if (!incident) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Incident not found in this organization',
      });
    }

    const relatedChecks = incident.monitorId
      ? await this.prisma.monitorCheckResult.findMany({
          where: { monitorId: incident.monitorId, organizationId },
          orderBy: { checkedAt: 'desc' },
          take: 15,
          select: {
            id: true,
            outcome: true,
            responseTimeMs: true,
            statusCode: true,
            checkedAt: true,
          },
        })
      : [];

    return {
      ...mapIncidentToDto(incident),
      events: incident.events.map((event) => ({
        id: event.id,
        incidentId: event.incidentId,
        eventType: event.eventType,
        message: event.message,
        createdAt: event.createdAt.toISOString(),
      })),
      notes: incident.notes.map((n) => ({
        id: n.id,
        incidentId: n.incidentId,
        authorUserId: n.authorUserId,
        authorName: n.author?.fullName ?? null,
        content: n.content,
        isInternal: n.isInternal,
        createdAt: n.createdAt.toISOString(),
      })),
      relatedChecks: relatedChecks.map((c) => ({
        id: c.id,
        outcome: c.outcome,
        responseTimeMs: c.responseTimeMs,
        statusCode: c.statusCode,
        checkedAt: c.checkedAt.toISOString(),
      })),
    };
  }

  async acknowledgeIncident(params: {
    organizationId: string;
    incidentId: string;
    userId: string;
    meta?: IncidentAuditMeta;
  }): Promise<IncidentDto> {
    const existing = await this.prisma.incident.findFirst({
      where: { id: params.incidentId, organizationId: params.organizationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Incident not found in this organization',
      });
    }
    if (existing.status === IncidentStatus.RESOLVED) {
      throw new BadRequestException({
        code: ErrorCodes.BAD_REQUEST,
        message: 'Resolved incidents cannot be acknowledged.',
      });
    }

    const now = new Date();
    const updated = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      // Manual acknowledgment MUST NOT auto-resolve the incident
      const saved = await tx.incident.update({
        where: { id: existing.id },
        data: {
          status: IncidentStatus.ACKNOWLEDGED,
          acknowledgedAt: existing.acknowledgedAt ?? now,
          acknowledgedById: existing.acknowledgedById ?? params.userId,
        },
        include: {
          monitor: { select: { name: true } },
          assignedTo: { select: { fullName: true } },
        },
      });

      await tx.alertEscalationState.updateMany({
        where: { incidentId: existing.id, organizationId: params.organizationId },
        data: { acknowledgedStop: true },
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: existing.id,
          eventType: 'INCIDENT_ACKNOWLEDGED',
          message: 'Incident manually acknowledged; escalation halted while investigation continues',
          userId: params.userId,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'INCIDENT_ACKNOWLEDGED',
          entity: 'Incident',
          entityId: existing.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return saved;
    });

    const dto = mapIncidentToDto(updated);
    this.eventsGateway?.emitToOrganization(params.organizationId, 'incident:updated', {
      incident: dto,
    });
    return dto;
  }

  async updateIncident(params: {
    organizationId: string;
    incidentId: string;
    userId: string;
    dto: UpdateIncidentDto;
    meta?: IncidentAuditMeta;
  }): Promise<IncidentDto> {
    const existing = await this.prisma.incident.findFirst({
      where: { id: params.incidentId, organizationId: params.organizationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Incident not found in this organization',
      });
    }

    if (params.dto.assignedToUserId) {
      const assigneeMember = await this.prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: params.organizationId,
            userId: params.dto.assignedToUserId,
          },
        },
      });
      if (!assigneeMember) {
        throw new BadRequestException({
          code: ErrorCodes.VALIDATION_ERROR,
          message: 'Assignee must belong to this organization.',
        });
      }
    }

    const now = new Date();
    const targetStatus = params.dto.status as unknown as IncidentStatus | undefined;

    const updated = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const saved = await tx.incident.update({
        where: { id: existing.id },
        data: {
          ...(targetStatus ? { status: targetStatus } : {}),
          ...(params.dto.severity
            ? { severity: params.dto.severity as unknown as IncidentSeverity }
            : {}),
          ...(params.dto.assignedToUserId !== undefined
            ? { assignedToUserId: params.dto.assignedToUserId }
            : {}),
          ...(params.dto.description !== undefined
            ? { description: params.dto.description }
            : {}),
          ...(params.dto.resolutionNotes !== undefined
            ? { resolutionNotes: params.dto.resolutionNotes }
            : {}),
          ...(targetStatus === IncidentStatus.ACKNOWLEDGED && !existing.acknowledgedAt
            ? { acknowledgedAt: now, acknowledgedById: params.userId }
            : {}),
          ...(targetStatus === IncidentStatus.RESOLVED
            ? { resolvedAt: existing.resolvedAt ?? now, resolvedById: params.userId }
            : {}),
        },
        include: {
          monitor: { select: { name: true } },
          assignedTo: { select: { fullName: true } },
        },
      });

      if (targetStatus === IncidentStatus.RESOLVED) {
        await tx.alertEscalationState.updateMany({
          where: { incidentId: existing.id, organizationId: params.organizationId },
          data: { resolvedStop: true },
        });
      }

      const changes: string[] = [];
      if (targetStatus && targetStatus !== existing.status) {
        changes.push(`status -> ${targetStatus}`);
      }
      if (
        params.dto.assignedToUserId !== undefined &&
        params.dto.assignedToUserId !== existing.assignedToUserId
      ) {
        changes.push(
          params.dto.assignedToUserId
            ? `assigned to ${params.dto.assignedToUserId}`
            : 'unassigned',
        );
      }
      if (params.dto.severity && params.dto.severity !== existing.severity) {
        changes.push(`severity -> ${params.dto.severity}`);
      }

      await tx.incidentEvent.create({
        data: {
          incidentId: existing.id,
          eventType: 'INCIDENT_UPDATED',
          message: changes.length > 0 ? `Updated: ${changes.join(', ')}` : 'Incident updated',
          userId: params.userId,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'INCIDENT_UPDATED',
          entity: 'Incident',
          entityId: existing.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: {
            status: saved.status,
            severity: saved.severity,
            assignedToUserId: saved.assignedToUserId,
          },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return saved;
    });

    const dto = mapIncidentToDto(updated);
    this.eventsGateway?.emitToOrganization(params.organizationId, 'incident:updated', {
      incident: dto,
    });
    return dto;
  }

  async addNote(params: {
    organizationId: string;
    incidentId: string;
    userId: string;
    dto: CreateIncidentNoteDto;
    meta?: IncidentAuditMeta;
  }): Promise<IncidentNoteDto> {
    const existing = await this.prisma.incident.findFirst({
      where: { id: params.incidentId, organizationId: params.organizationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Incident not found in this organization',
      });
    }

    const note = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const created = await tx.incidentNote.create({
        data: {
          organizationId: params.organizationId,
          incidentId: existing.id,
          authorUserId: params.userId,
          content: params.dto.content,
          isInternal: params.dto.isInternal,
        },
        include: { author: { select: { fullName: true } } },
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: existing.id,
          eventType: 'INCIDENT_NOTE_ADDED',
          message: params.dto.isInternal ? 'Internal investigation note added' : 'Incident note added',
          userId: params.userId,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'INCIDENT_NOTE_CREATED',
          entity: 'IncidentNote',
          entityId: created.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return created;
    });

    return {
      id: note.id,
      incidentId: note.incidentId,
      authorUserId: note.authorUserId,
      authorName: note.author?.fullName ?? null,
      content: note.content,
      isInternal: note.isInternal,
      createdAt: note.createdAt.toISOString(),
    };
  }
}
