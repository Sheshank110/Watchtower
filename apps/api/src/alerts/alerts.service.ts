import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  AlertEventType,
  IncidentSeverity,
  IncidentStatus,
  Prisma,
} from '@watchtower/database';
import {
  AlertEventType as SharedAlertEventType,
  ErrorCodes,
  IncidentSeverity as SharedIncidentSeverity,
  NOTIFICATION_DISPATCH_JOB_NAME,
  NOTIFICATION_QUEUE_NAME,
  OrgAlertRuleDto,
} from '@watchtower/shared';
import {
  CreateAlertRuleDto,
  CreateMaintenanceWindowDto,
  UpdateAlertRuleDto,
} from '@watchtower/validators';
import { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RedisService } from '../redis/redis.service';

export interface AlertAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapRuleDto(row: {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  eventType: string;
  severity: string;
  enabled: boolean;
  conditionsJson: unknown;
  channelIds: string[];
  cooldownSeconds: number;
  repeatIntervalSeconds: number;
  escalationDelaySeconds: number;
  escalationChannelIds: string[];
  lastTriggeredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): OrgAlertRuleDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    description: row.description,
    eventType: row.eventType as SharedAlertEventType,
    severity: row.severity as SharedIncidentSeverity,
    enabled: row.enabled,
    conditions:
      row.conditionsJson && typeof row.conditionsJson === 'object'
        ? (row.conditionsJson as Record<string, unknown>)
        : {},
    channelIds: row.channelIds,
    cooldownSeconds: row.cooldownSeconds,
    repeatIntervalSeconds: row.repeatIntervalSeconds,
    escalationDelaySeconds: row.escalationDelaySeconds,
    escalationChannelIds: row.escalationChannelIds,
    lastTriggeredAt: row.lastTriggeredAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
    private readonly config: AppConfigService,
    private readonly redis: RedisService,
    @Optional() private readonly entitlements?: EntitlementsService,
  ) {}

  async listRules(organizationId: string): Promise<OrgAlertRuleDto[]> {
    const rows = await this.prisma.orgAlertRule.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapRuleDto);
  }

  async createRule(params: {
    organizationId: string;
    userId: string;
    dto: CreateAlertRuleDto;
    meta?: AlertAuditMeta;
  }): Promise<OrgAlertRuleDto> {
    await this.entitlements?.assertQuotaAvailable(
      params.organizationId,
      'alert_rule',
    );

    const created = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const rule = await tx.orgAlertRule.create({
        data: {
          organizationId: params.organizationId,
          name: params.dto.name,
          description: params.dto.description ?? null,
          eventType: params.dto.eventType as unknown as AlertEventType,
          severity: params.dto.severity as unknown as IncidentSeverity,
          enabled: params.dto.enabled,
          conditionsJson: params.dto.conditions as Prisma.InputJsonValue,
          channelIds: params.dto.channelIds,
          cooldownSeconds: params.dto.cooldownSeconds,
          repeatIntervalSeconds: params.dto.repeatIntervalSeconds,
          escalationDelaySeconds: params.dto.escalationDelaySeconds,
          escalationChannelIds: params.dto.escalationChannelIds,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'ALERT_RULE_CREATED',
          entity: 'OrgAlertRule',
          entityId: rule.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: { name: rule.name, eventType: rule.eventType },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return rule;
    });

    return mapRuleDto(created);
  }

  async updateRule(params: {
    organizationId: string;
    ruleId: string;
    userId: string;
    dto: UpdateAlertRuleDto;
    meta?: AlertAuditMeta;
  }): Promise<OrgAlertRuleDto> {
    const existing = await this.prisma.orgAlertRule.findFirst({
      where: { id: params.ruleId, organizationId: params.organizationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.ALERT_RULE_NOT_FOUND,
        message: 'Alert rule not found in this organization.',
      });
    }

    const updated = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const row = await tx.orgAlertRule.update({
        where: { id: existing.id },
        data: {
          ...(params.dto.name !== undefined ? { name: params.dto.name } : {}),
          ...(params.dto.description !== undefined
            ? { description: params.dto.description }
            : {}),
          ...(params.dto.eventType !== undefined
            ? { eventType: params.dto.eventType as unknown as AlertEventType }
            : {}),
          ...(params.dto.severity !== undefined
            ? { severity: params.dto.severity as unknown as IncidentSeverity }
            : {}),
          ...(params.dto.enabled !== undefined
            ? { enabled: params.dto.enabled }
            : {}),
          ...(params.dto.conditions !== undefined
            ? { conditionsJson: params.dto.conditions as Prisma.InputJsonValue }
            : {}),
          ...(params.dto.channelIds !== undefined
            ? { channelIds: params.dto.channelIds }
            : {}),
          ...(params.dto.cooldownSeconds !== undefined
            ? { cooldownSeconds: params.dto.cooldownSeconds }
            : {}),
          ...(params.dto.repeatIntervalSeconds !== undefined
            ? { repeatIntervalSeconds: params.dto.repeatIntervalSeconds }
            : {}),
          ...(params.dto.escalationDelaySeconds !== undefined
            ? { escalationDelaySeconds: params.dto.escalationDelaySeconds }
            : {}),
          ...(params.dto.escalationChannelIds !== undefined
            ? { escalationChannelIds: params.dto.escalationChannelIds }
            : {}),
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'ALERT_RULE_UPDATED',
          entity: 'OrgAlertRule',
          entityId: row.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return row;
    });

    return mapRuleDto(updated);
  }

  async deleteRule(params: {
    organizationId: string;
    ruleId: string;
    userId: string;
    meta?: AlertAuditMeta;
  }) {
    const existing = await this.prisma.orgAlertRule.findFirst({
      where: { id: params.ruleId, organizationId: params.organizationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.ALERT_RULE_NOT_FOUND,
        message: 'Alert rule not found.',
      });
    }

    await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      await tx.orgAlertRule.delete({ where: { id: existing.id } });
      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'ALERT_RULE_DELETED',
          entity: 'OrgAlertRule',
          entityId: existing.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx as unknown as Prisma.TransactionClient,
      );
    });

    return { deleted: true, ruleId: existing.id };
  }

  async listMaintenanceWindows(organizationId: string) {
    const rows = await this.prisma.maintenanceWindow.findMany({
      where: { organizationId },
      orderBy: { startsAt: 'desc' },
    });
    return rows.map((w) => ({
      id: w.id,
      organizationId: w.organizationId,
      name: w.name,
      description: w.description,
      startsAt: w.startsAt.toISOString(),
      endsAt: w.endsAt.toISOString(),
      monitorIds: w.monitorIds,
      createdAt: w.createdAt.toISOString(),
    }));
  }

  async createMaintenanceWindow(params: {
    organizationId: string;
    userId: string;
    dto: CreateMaintenanceWindowDto;
  }) {
    const windowRow = await this.prisma.maintenanceWindow.create({
      data: {
        organizationId: params.organizationId,
        name: params.dto.name,
        description: params.dto.description ?? null,
        startsAt: new Date(params.dto.startsAt),
        endsAt: new Date(params.dto.endsAt),
        monitorIds: params.dto.monitorIds,
        createdByUserId: params.userId,
      },
    });
    await this.auditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: 'MAINTENANCE_WINDOW_CREATED',
      entity: 'MaintenanceWindow',
      entityId: windowRow.id,
    });
    return {
      ...windowRow,
      startsAt: windowRow.startsAt.toISOString(),
      endsAt: windowRow.endsAt.toISOString(),
      createdAt: windowRow.createdAt.toISOString(),
    };
  }

  async deleteMaintenanceWindow(organizationId: string, windowId: string) {
    const existing = await this.prisma.maintenanceWindow.findFirst({
      where: { id: windowId, organizationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Maintenance window not found.',
      });
    }
    await this.prisma.maintenanceWindow.delete({ where: { id: existing.id } });
    return { deleted: true };
  }

  async enqueueOrDispatchChannels(params: {
    organizationId: string;
    channelIds: string[];
    incidentId?: string;
    alertRuleId?: string;
    eventType: string;
    title: string;
    message: string;
    severity: string;
  }) {
    const client = this.redis.getClient();
    const channels = await this.prisma.notificationChannel.findMany({
      where: {
        organizationId: params.organizationId,
        id: { in: params.channelIds },
        isEnabled: true,
      },
    });

    if (client && this.redis.getClient() !== null) {
      try {
        const ping = await this.redis.ping();
        if (ping.status === 'up') {
          const parsed = new URL(this.config.redisUrl);
          const q = new Queue(NOTIFICATION_QUEUE_NAME, {
            connection: {
              host: parsed.hostname || 'localhost',
              port: parsed.port ? Number(parsed.port) : 6379,
              maxRetriesPerRequest: null,
              enableReadyCheck: false,
            },
          });
          try {
            for (const ch of channels) {
              await q.add(NOTIFICATION_DISPATCH_JOB_NAME, {
                organizationId: params.organizationId,
                channelId: ch.id,
                incidentId: params.incidentId,
                alertRuleId: params.alertRuleId,
                eventType: params.eventType,
                title: params.title,
                message: params.message,
                severity: params.severity,
              });
            }
            return { queued: channels.length, deliveredInline: 0 };
          } finally {
            await q.close().catch(() => undefined);
          }
        }
      } catch {
        // Fallback to inline delivery cleanly if Redis unavailable
      }
    }

    let deliveredInline = 0;
    for (const ch of channels) {
      await this.notifications.dispatchSingleChannel({
        organizationId: params.organizationId,
        channel: ch,
        incidentId: params.incidentId,
        alertRuleId: params.alertRuleId,
        eventType: params.eventType,
        title: params.title,
        message: params.message,
        severity: params.severity,
      });
      deliveredInline += 1;
    }

    return { queued: 0, deliveredInline };
  }

  /**
   * Evaluates matching OrgAlertRules for an event, enforces cooldown deduplication,
   * respects active maintenance windows, creates in-app notification & escalation state,
   * and dispatches configured destinations.
   */
  async evaluateAlertEvent(params: {
    organizationId: string;
    eventType: SharedAlertEventType;
    incidentId?: string;
    monitorId?: string;
    title: string;
    message: string;
    severity: string;
  }) {
    const now = new Date();

    const activeWindow = await this.prisma.maintenanceWindow.findFirst({
      where: {
        organizationId: params.organizationId,
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
    });
    if (
      activeWindow &&
      (activeWindow.monitorIds.length === 0 ||
        (params.monitorId && activeWindow.monitorIds.includes(params.monitorId)))
    ) {
      return { suppressedByMaintenance: true, rulesTriggered: 0 };
    }

    const matchingRules = await this.prisma.orgAlertRule.findMany({
      where: {
        organizationId: params.organizationId,
        enabled: true,
        eventType: params.eventType as unknown as AlertEventType,
      },
    });

    let rulesTriggered = 0;

    for (const rule of matchingRules) {
      if (
        rule.lastTriggeredAt &&
        now.getTime() - rule.lastTriggeredAt.getTime() <
          rule.cooldownSeconds * 1000
      ) {
        continue; // Cooldown prevents alert storms
      }

      rulesTriggered += 1;
      await this.prisma.orgAlertRule.update({
        where: { id: rule.id },
        data: { lastTriggeredAt: now },
      });

      await this.notifications.createInAppNotification({
        organizationId: params.organizationId,
        incidentId: params.incidentId ?? null,
        title: params.title,
        message: params.message,
        severity: params.severity,
        category: params.eventType,
      });

      if (rule.channelIds.length > 0) {
        await this.enqueueOrDispatchChannels({
          organizationId: params.organizationId,
          channelIds: rule.channelIds,
          incidentId: params.incidentId,
          alertRuleId: rule.id,
          eventType: params.eventType,
          title: params.title,
          message: params.message,
          severity: params.severity,
        });
      }

      if (params.incidentId && rule.escalationChannelIds.length > 0) {
        const nextEscalationAt = new Date(
          now.getTime() + rule.escalationDelaySeconds * 1000,
        );
        await this.prisma.alertEscalationState.upsert({
          where: {
            incidentId_alertRuleId: {
              incidentId: params.incidentId,
              alertRuleId: rule.id,
            },
          },
          create: {
            organizationId: params.organizationId,
            incidentId: params.incidentId,
            alertRuleId: rule.id,
            currentStep: 1,
            lastNotifiedAt: now,
            nextEscalationAt,
          },
          update: {
            lastNotifiedAt: now,
            nextEscalationAt,
            acknowledgedStop: false,
            resolvedStop: false,
          },
        });
      }
    }

    return { suppressedByMaintenance: false, rulesTriggered };
  }

  async processPendingEscalations(now: Date = new Date()) {
    const dueStates = await this.prisma.alertEscalationState.findMany({
      where: {
        acknowledgedStop: false,
        resolvedStop: false,
        nextEscalationAt: { lte: now },
      },
      include: {
        incident: true,
        alertRule: true,
      },
    });

    let escalatedCount = 0;

    for (const state of dueStates) {
      if (
        state.incident.status === IncidentStatus.ACKNOWLEDGED ||
        state.incident.status === IncidentStatus.RESOLVED
      ) {
        await this.prisma.alertEscalationState.update({
          where: { id: state.id },
          data: {
            acknowledgedStop: state.incident.status === IncidentStatus.ACKNOWLEDGED,
            resolvedStop: state.incident.status === IncidentStatus.RESOLVED,
            nextEscalationAt: null,
          },
        });
        continue;
      }

      const nextStep = state.currentStep + 1;
      await this.enqueueOrDispatchChannels({
        organizationId: state.organizationId,
        channelIds: state.alertRule.escalationChannelIds,
        incidentId: state.incidentId,
        alertRuleId: state.alertRuleId,
        eventType: `${state.alertRule.eventType}_ESCALATION_STEP_${nextStep}`,
        title: `[ESCALATION Step ${nextStep}] ${state.incident.title}`,
        message: `Incident remains unacknowledged past ${state.alertRule.escalationDelaySeconds}s escalation threshold.`,
        severity: state.incident.severity,
      });

      await this.notifications.createInAppNotification({
        organizationId: state.organizationId,
        incidentId: state.incidentId,
        title: `Escalated (Step ${nextStep}): ${state.incident.title}`,
        message: 'Unacknowledged incident escalated to secondary responders.',
        severity: state.incident.severity,
        category: 'ESCALATION',
      });

      const repeatMs =
        state.alertRule.repeatIntervalSeconds > 0
          ? state.alertRule.repeatIntervalSeconds * 1000
          : null;

      await this.prisma.alertEscalationState.update({
        where: { id: state.id },
        data: {
          currentStep: nextStep,
          lastNotifiedAt: now,
          nextEscalationAt: repeatMs ? new Date(now.getTime() + repeatMs) : null,
        },
      });
      escalatedCount += 1;
    }

    return { evaluated: dueStates.length, escalatedCount };
  }
}
