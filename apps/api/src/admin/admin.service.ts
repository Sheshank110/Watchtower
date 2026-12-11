import { Injectable, NotFoundException } from '@nestjs/common';
import {
  IncidentStatus,
  IntegrationHealthStatus,
  SubscriptionStatus,
} from '@watchtower/database';
import {
  AGENT_QUEUE_NAME,
  ErrorCodes,
  MONITOR_QUEUE_NAME,
  NETWORK_POLL_QUEUE_NAME,
  NOTIFICATION_QUEUE_NAME,
} from '@watchtower/shared';
import { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async getPlatformOverview(adminUserId: string) {
    const [
      totalUsers,
      totalOrganizations,
      suspendedOrganizations,
      activeSubscriptions,
      totalMonitors,
      totalAgents,
      openIncidents,
      totalIncidents,
      health,
    ] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.organization.count({ where: { deletedAt: null } }),
      this.prisma.organization.count({
        where: { deletedAt: null, isSuspended: true },
      }),
      this.prisma.subscription.count({
        where: {
          status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING] },
        },
      }),
      this.prisma.monitor.count({ where: { deletedAt: null } }),
      this.prisma.agent.count({ where: { deletedAt: null } }),
      this.prisma.incident.count({
        where: {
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
      this.prisma.incident.count(),
      this.getPlatformHealth(adminUserId),
    ]);

    return {
      totalUsers,
      totalOrganizations,
      suspendedOrganizations,
      activeSubscriptions,
      totalMonitors,
      totalAgents,
      openIncidents,
      totalIncidents,
      health,
    };
  }

  async listOrganizations(
    adminUserId: string,
    page = 1,
    limit = 25,
    search?: string,
  ) {
    const skip = (page - 1) * limit;
    const where = {
      deletedAt: null,
      ...(search?.trim()
        ? {
            OR: [
              { name: { contains: search.trim(), mode: 'insensitive' as const } },
              { slug: { contains: search.trim(), mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [orgs, total] = await Promise.all([
      this.prisma.organization.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          subscription: { include: { plan: true } },
          _count: {
            select: {
              members: true,
              monitors: true,
              agents: true,
              incidents: true,
            },
          },
        },
      }),
      this.prisma.organization.count({ where }),
    ]);

    await this.auditService.log({
      userId: adminUserId,
      action: 'ADMIN_ORGANIZATIONS_VIEWED',
      entity: 'Platform',
      metadata: { count: orgs.length, page },
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      organizations: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        isSuspended: o.isSuspended,
        suspendedAt: o.suspendedAt?.toISOString() ?? null,
        suspensionReason: o.suspensionReason,
        planTier: o.subscription?.plan.tier ?? 'FREE',
        subscriptionStatus: o.subscription?.status ?? 'NONE',
        memberCount: o._count.members,
        monitorCount: o._count.monitors,
        agentCount: o._count.agents,
        incidentCount: o._count.incidents,
        createdAt: o.createdAt.toISOString(),
      })),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async getOrganizationDetail(adminUserId: string, organizationId: string) {
    const org = await this.prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      include: {
        subscription: { include: { plan: true } },
        _count: {
          select: {
            members: true,
            monitors: true,
            agents: true,
            applications: true,
            networkDevices: true,
            incidents: true,
          },
        },
      },
    });
    if (!org) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Organization not found.',
      });
    }

    await this.auditService.log({
      organizationId,
      userId: adminUserId,
      action: 'ADMIN_ORG_DETAIL_INSPECTED',
      entity: 'Organization',
      entityId: organizationId,
      metadata: { scope: 'non_secret_usage_and_subscription' },
    });

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      isSuspended: org.isSuspended,
      suspendedAt: org.suspendedAt?.toISOString() ?? null,
      suspensionReason: org.suspensionReason,
      createdAt: org.createdAt.toISOString(),
      subscription: org.subscription
        ? {
            id: org.subscription.id,
            planTier: org.subscription.plan.tier,
            planName: org.subscription.plan.name,
            status: org.subscription.status,
            currentPeriodEnd: org.subscription.currentPeriodEnd.toISOString(),
          }
        : null,
      usageCounts: org._count,
    };
  }

  async setOrganizationSuspension(params: {
    adminUserId: string;
    organizationId: string;
    suspended: boolean;
    reason?: string;
  }) {
    const updated = await this.prisma.organization.update({
      where: { id: params.organizationId },
      data: {
        isSuspended: params.suspended,
        suspendedAt: params.suspended ? new Date() : null,
        suspensionReason: params.suspended ? (params.reason || 'Administrative hold') : null,
      },
    });

    await this.auditService.log({
      organizationId: updated.id,
      userId: params.adminUserId,
      action: params.suspended ? 'ADMIN_ORG_SUSPENDED' : 'ADMIN_ORG_REACTIVATED',
      entity: 'Organization',
      entityId: updated.id,
      metadata: { reason: updated.suspensionReason },
    });

    return {
      id: updated.id,
      isSuspended: updated.isSuspended,
      suspendedAt: updated.suspendedAt?.toISOString() ?? null,
      suspensionReason: updated.suspensionReason,
    };
  }

  async listUsers(page = 1, limit = 25) {
    const skip = (page - 1) * limit;
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          email: true,
          fullName: true,
          platformRole: true,
          isEmailVerified: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          _count: { select: { memberships: true } },
        },
      }),
      this.prisma.user.count({ where: { deletedAt: null } }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      users: users.map((u) => ({
        ...u,
        organizationCount: u._count.memberships,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        createdAt: u.createdAt.toISOString(),
      })),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async listSubscriptions(page = 1, limit = 25) {
    const skip = (page - 1) * limit;
    const [plans, subs, total] = await Promise.all([
      this.entitlements.listActivePlans(),
      this.prisma.subscription.findMany({
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
        include: {
          plan: true,
          organization: { select: { id: true, name: true, slug: true } },
        },
      }),
      this.prisma.subscription.count(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      plans,
      subscriptions: subs.map((s) => ({
        id: s.id,
        organizationId: s.organizationId,
        organizationName: s.organization.name,
        planTier: s.plan.tier,
        planName: s.plan.name,
        status: s.status,
        billingInterval: s.billingInterval,
        provider: s.provider,
        currentPeriodEnd: s.currentPeriodEnd.toISOString(),
      })),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async listPayments(page = 1, limit = 25) {
    const skip = (page - 1) * limit;
    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          organization: { select: { id: true, name: true } },
        },
      }),
      this.prisma.payment.count(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      payments: payments.map((p) => ({
        id: p.id,
        organizationId: p.organizationId,
        organizationName: p.organization.name,
        provider: p.provider,
        providerOrderId: p.providerOrderId,
        amountCents: p.amountCents,
        currency: p.currency,
        status: p.status,
        failureReason: p.failureReason,
        paidAt: p.paidAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async getPlatformMonitoringSummary() {
    const [
      monitorsByStatus,
      agentsByStatus,
      openIncidents,
      failingIntegrations,
      recentFailedDeliveries,
    ] = await Promise.all([
      this.prisma.monitor.groupBy({
        by: ['status'],
        where: { deletedAt: null },
        _count: { status: true },
      }),
      this.prisma.agent.groupBy({
        by: ['status'],
        where: { deletedAt: null },
        _count: { status: true },
      }),
      this.prisma.incident.count({
        where: {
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
      this.prisma.integration.count({
        where: { deletedAt: null, healthStatus: IntegrationHealthStatus.ERROR },
      }),
      this.prisma.notificationDelivery.count({
        where: { status: 'FAILED' },
      }),
    ]);

    return {
      monitorsByStatus: monitorsByStatus.map((m) => ({
        status: m.status,
        count: m._count.status,
      })),
      agentsByStatus: agentsByStatus.map((a) => ({
        status: a.status,
        count: a._count.status,
      })),
      openIncidents,
      failingIntegrations,
      recentFailedDeliveries,
    };
  }

  async getPlatformHealth(adminUserId: string) {
    const dbStart = Date.now();
    let dbStatus: 'up' | 'down' = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = 'down';
    }
    const dbLatencyMs = Date.now() - dbStart;

    const redisHealth = await this.redis.ping();
    const queueNames = [
      MONITOR_QUEUE_NAME,
      AGENT_QUEUE_NAME,
      NETWORK_POLL_QUEUE_NAME,
      NOTIFICATION_QUEUE_NAME,
    ];
    const queues: Array<{
      name: string;
      status: string;
      waiting: number;
      failed: number;
    }> = [];

    const client = this.redis.getClient();
    if (client && redisHealth.status === 'up') {
      const parsed = new URL(this.config.redisUrl);
      const connection = {
        host: parsed.hostname || 'localhost',
        port: parsed.port ? Number(parsed.port) : 6379,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      };
      for (const qName of queueNames) {
        const q = new Queue(qName, { connection });
        try {
          const counts = await q.getJobCounts('waiting', 'failed', 'active');
          queues.push({
            name: qName,
            status: 'connected',
            waiting: counts.waiting ?? 0,
            failed: counts.failed ?? 0,
          });
        } catch {
          queues.push({ name: qName, status: 'unavailable', waiting: 0, failed: 0 });
        } finally {
          await q.close().catch(() => undefined);
        }
      }
    } else {
      for (const qName of queueNames) {
        queues.push({ name: qName, status: 'redis_offline', waiting: 0, failed: 0 });
      }
    }

    const totalIntegrations = await this.prisma.integration.count({
      where: { deletedAt: null },
    });
    const healthyIntegrations = await this.prisma.integration.count({
      where: { deletedAt: null, healthStatus: IntegrationHealthStatus.HEALTHY },
    });

    void adminUserId;

    return {
      api: { status: 'up', uptimeSeconds: Math.round(process.uptime()) },
      database: { status: dbStatus, latencyMs: dbLatencyMs },
      redis: redisHealth,
      queues,
      integrations: {
        total: totalIntegrations,
        healthy: healthyIntegrations,
      },
      checkedAt: new Date().toISOString(),
    };
  }

  async listGlobalAuditLogs(page = 1, limit = 40) {
    const skip = (page - 1) * limit;
    const [logs, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          organizationId: true,
          userId: true,
          action: true,
          entity: true,
          entityId: true,
          ipAddress: true,
          createdAt: true,
        },
      }),
      this.prisma.auditLog.count(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      logs: logs.map((l) => ({
        ...l,
        createdAt: l.createdAt.toISOString(),
      })),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }
}
