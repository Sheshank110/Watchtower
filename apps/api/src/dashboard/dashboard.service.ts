import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  AgentStatus,
  ApplicationHealthStatus,
  IncidentStatus,
  MonitorStatus,
  SubscriptionTier,
  SubscriptionStatus,
} from '@watchtower/database';
import { DashboardOverviewDto, ErrorCodes, Permissions } from '@watchtower/shared';
import { AuthenticatedPrincipal } from '../common/decorators/auth-context.decorator';
import { EntitlementsService } from '../billing/entitlements.service';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async resolveAuthorizedOrgId(
    principalOrUserId: AuthenticatedPrincipal | string,
    requestedOrgId?: string,
  ): Promise<string> {
    if (typeof principalOrUserId !== 'string' && principalOrUserId.authType === 'api_key') {
      const apiKeyOrgId = principalOrUserId.apiKeyOrganizationId;
      if (!apiKeyOrgId) {
        throw new ForbiddenException({
          code: ErrorCodes.FORBIDDEN,
          message: 'API key is missing organization scope.',
        });
      }
      if (requestedOrgId && requestedOrgId !== apiKeyOrgId) {
        throw new ForbiddenException({
          code: ErrorCodes.TENANT_MISMATCH,
          message: 'API key is not authorized for the requested organization.',
        });
      }
      const scopes = principalOrUserId.apiKeyScopes ?? [];
      if (
        !scopes.includes(Permissions.ORG_READ) &&
        !scopes.includes(Permissions.MONITOR_READ)
      ) {
        throw new ForbiddenException({
          code: ErrorCodes.FORBIDDEN,
          message: 'API key lacks org:read or monitor:read permission for dashboard access.',
        });
      }
      return apiKeyOrgId;
    }

    const userId =
      typeof principalOrUserId === 'string' ? principalOrUserId : principalOrUserId.id;

    if (requestedOrgId) {
      const member = await this.prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: requestedOrgId,
            userId,
          },
        },
      });
      if (!member) {
        throw new ForbiddenException({
          code: ErrorCodes.FORBIDDEN,
          message: 'Not a member of the requested organization.',
        });
      }
      return requestedOrgId;
    }

    const firstMembership = await this.prisma.organizationMember.findFirst({
      where: { userId, organization: { deletedAt: null } },
      orderBy: { createdAt: 'asc' },
      select: { organizationId: true },
    });
    if (!firstMembership) {
      throw new ForbiddenException({
        code: ErrorCodes.FORBIDDEN,
        message: 'No active organization membership found.',
      });
    }
    return firstMembership.organizationId;
  }

  async getOverview(
    principal: AuthenticatedPrincipal | string,
    requestedOrgId?: string,
  ): Promise<DashboardOverviewDto> {
    const organizationId = await this.resolveAuthorizedOrgId(principal, requestedOrgId);
    const { subscription, usage } =
      await this.entitlements.getUsageSnapshot(organizationId);

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);

    const [
      totalMonitors,
      onlineMonitors,
      offlineMonitors,
      pausedMonitors,
      registeredAgents,
      onlineAgents,
      offlineAgents,
      monitoredApplications,
      healthyApplications,
      networkDevices,
      onlineNetworkDevices,
      iotDevices,
      openIncidents,
      recentRecoveries,
      unreadNotifications,
    ] = await Promise.all([
      this.prisma.monitor.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.monitor.count({
        where: { organizationId, deletedAt: null, status: MonitorStatus.UP },
      }),
      this.prisma.monitor.count({
        where: { organizationId, deletedAt: null, status: MonitorStatus.DOWN },
      }),
      this.prisma.monitor.count({
        where: { organizationId, deletedAt: null, status: MonitorStatus.PAUSED },
      }),
      this.prisma.agent.count({
        where: { organizationId, deletedAt: null, status: { not: AgentStatus.REVOKED } },
      }),
      this.prisma.agent.count({
        where: { organizationId, deletedAt: null, status: AgentStatus.ONLINE },
      }),
      this.prisma.agent.count({
        where: { organizationId, deletedAt: null, status: AgentStatus.OFFLINE },
      }),
      this.prisma.application.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.application.count({
        where: {
          organizationId,
          deletedAt: null,
          healthStatus: ApplicationHealthStatus.HEALTHY,
        },
      }),
      this.prisma.networkDevice.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.networkDevice.count({
        where: { organizationId, deletedAt: null, isOnline: true },
      }),
      this.prisma.ioTDevice.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.incident.count({
        where: {
          organizationId,
          status: {
            in: [
              IncidentStatus.OPEN,
              IncidentStatus.TRIGGERED,
              IncidentStatus.ACKNOWLEDGED,
              IncidentStatus.INVESTIGATING,
            ],
          },
        },
      }),
      this.prisma.incident.count({
        where: {
          organizationId,
          status: IncidentStatus.RESOLVED,
          resolvedAt: { gte: sevenDaysAgo },
        },
      }),
      this.prisma.inAppNotification.count({
        where: {
          organizationId,
          isRead: false,
          ...(typeof principal !== 'string' && principal.authType === 'api_key'
            ? { userId: null }
            : {
                OR: [
                  { userId: typeof principal === 'string' ? principal : principal.id },
                  { userId: null },
                ],
              }),
        },
      }),
    ]);

    return {
      organizationId,
      totalMonitors,
      onlineMonitors,
      offlineMonitors,
      pausedMonitors,
      registeredAgents,
      onlineAgents,
      offlineAgents,
      monitoredApplications,
      healthyApplications,
      networkDevices,
      onlineNetworkDevices,
      iotDevices,
      openIncidents,
      recentRecoveries,
      unreadNotifications,
      subscription: {
        tier: subscription.plan.tier as unknown as DashboardOverviewDto['subscription']['tier'],
        planName: subscription.plan.name,
        status: subscription.status as unknown as DashboardOverviewDto['subscription']['status'],
        monitorsUsed: usage.monitorsUsed,
        monitorsLimit: usage.monitorsLimit,
        agentsUsed: usage.agentsUsed,
        agentsLimit: usage.agentsLimit,
        appsUsed: usage.appsUsed,
        appsLimit: usage.appsLimit,
        networkDevicesUsed: usage.networkDevicesUsed,
        networkDevicesLimit: usage.networkDevicesLimit,
      },
    };
  }

  async getHealthSummary(
    principal: AuthenticatedPrincipal | string,
    requestedOrgId?: string,
  ) {
    const organizationId = await this.resolveAuthorizedOrgId(principal, requestedOrgId);
    const since24h = new Date(Date.now() - 24 * 3600 * 1000);

    const [
      recentChecks,
      agents,
      applications,
      networkDevices,
      recentDeliveries,
    ] = await Promise.all([
      this.prisma.monitorCheckResult.findMany({
        where: { organizationId, checkedAt: { gte: since24h } },
        select: { isUp: true, responseTimeMs: true, checkedAt: true },
        orderBy: { checkedAt: 'asc' },
        take: 1000,
      }),
      this.prisma.agent.findMany({
        where: { organizationId, deletedAt: null, status: { not: AgentStatus.REVOKED } },
        select: {
          id: true,
          hostname: true,
          platform: true,
          status: true,
          lastHeartbeatAt: true,
        },
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.application.findMany({
        where: { organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          environment: true,
          healthStatus: true,
          lastHeartbeatAt: true,
        },
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.networkDevice.findMany({
        where: { organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          deviceType: true,
          isOnline: true,
          lastCheckedAt: true,
        },
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.notificationDelivery.groupBy({
        by: ['status'],
        where: { organizationId, createdAt: { gte: since24h } },
        _count: { status: true },
      }),
    ]);

    const totalChecks = recentChecks.length;
    const upChecks = recentChecks.filter((c) => c.isUp).length;
    const uptime24hPercent =
      totalChecks > 0 ? Number(((upChecks / totalChecks) * 100).toFixed(2)) : null;

    const bucketMap = new Map<string, { sum: number; count: number; up: number }>();
    for (const c of recentChecks) {
      const bucket = c.checkedAt.toISOString().slice(0, 13) + ':00Z';
      const entry = bucketMap.get(bucket) ?? { sum: 0, count: 0, up: 0 };
      entry.sum += c.responseTimeMs;
      entry.count += 1;
      if (c.isUp) entry.up += 1;
      bucketMap.set(bucket, entry);
    }

    const deliverySummary = {
      sent: 0,
      failed: 0,
      pending: 0,
    };
    for (const row of recentDeliveries) {
      if (row.status === 'SENT') deliverySummary.sent = row._count.status;
      if (row.status === 'FAILED') deliverySummary.failed = row._count.status;
      if (row.status === 'PENDING') deliverySummary.pending = row._count.status;
    }

    return {
      organizationId,
      uptime24hPercent,
      totalChecks24h: totalChecks,
      latencyTrend: Array.from(bucketMap.entries()).map(([bucket, stats]) => ({
        bucket,
        avgLatencyMs: Math.round(stats.sum / stats.count),
        uptimePercent: Number(((stats.up / stats.count) * 100).toFixed(2)),
      })),
      agents: agents.map((a) => ({
        ...a,
        lastHeartbeatAt: a.lastHeartbeatAt?.toISOString() ?? null,
      })),
      applications: applications.map((app) => ({
        ...app,
        lastHeartbeatAt: app.lastHeartbeatAt?.toISOString() ?? null,
      })),
      networkDevices: networkDevices.map((d) => ({
        ...d,
        lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
      })),
      notifications24h: deliverySummary,
      unusedPlaceholder: false,
      tiersSupported: [SubscriptionTier.FREE, SubscriptionStatus.ACTIVE],
    };
  }

  async getRecentActivity(
    principal: AuthenticatedPrincipal | string,
    requestedOrgId?: string,
  ) {
    const organizationId = await this.resolveAuthorizedOrgId(principal, requestedOrgId);

    const [recentIncidents, recentChecks, recentAudits] = await Promise.all([
      this.prisma.incident.findMany({
        where: { organizationId },
        orderBy: { lastObservedAt: 'desc' },
        take: 10,
        select: {
          id: true,
          title: true,
          source: true,
          severity: true,
          status: true,
          startedAt: true,
          resolvedAt: true,
        },
      }),
      this.prisma.monitorCheckResult.findMany({
        where: { organizationId },
        orderBy: { checkedAt: 'desc' },
        take: 15,
        select: {
          id: true,
          monitorId: true,
          outcome: true,
          isUp: true,
          responseTimeMs: true,
          checkedAt: true,
          monitor: { select: { name: true, type: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: {
          id: true,
          action: true,
          entity: true,
          entityId: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      organizationId,
      recentIncidents: recentIncidents.map((i) => ({
        ...i,
        startedAt: i.startedAt.toISOString(),
        resolvedAt: i.resolvedAt?.toISOString() ?? null,
      })),
      recentChecks: recentChecks.map((c) => ({
        id: c.id,
        monitorId: c.monitorId,
        monitorName: c.monitor.name,
        monitorType: c.monitor.type,
        outcome: c.outcome,
        isUp: c.isUp,
        responseTimeMs: c.responseTimeMs,
        checkedAt: c.checkedAt.toISOString(),
      })),
      recentAudits: recentAudits.map((a) => ({
        ...a,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }
}
