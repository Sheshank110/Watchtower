import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  AgentStatus,
  BillingInterval,
  PaymentProvider,
  Prisma,
  SubscriptionStatus,
  SubscriptionTier,
} from '@watchtower/database';
import { ErrorCodes, PlanDto } from '@watchtower/shared';
import { PrismaService } from '../database/prisma.service';

export type QuotaResource =
  | 'monitor'
  | 'agent'
  | 'application'
  | 'network_device'
  | 'alert_rule';

const DEFAULT_PLAN_DEFINITIONS = [
  {
    name: 'Free Community',
    tier: SubscriptionTier.FREE,
    description: 'Core availability monitoring for personal projects and evaluation.',
    priceMonthlyCents: 0,
    priceYearlyCents: 0,
    currency: 'USD',
    maxMonitors: 5,
    minCheckIntervalSec: 60,
    maxAgents: 1,
    maxApplications: 2,
    maxNetworkDevices: 2,
    maxAlertRules: 5,
    retentionDays: 7,
    allowSnmp: false,
    allowSecurityEvents: false,
    allowTelegram: false,
    allowWebhooks: false,
    allowReports: false,
    isCustom: false,
    isActive: true,
  },
  {
    name: 'Starter Developer',
    tier: SubscriptionTier.STARTER,
    description: 'Expanded checks, server agents, email alerts, and 30-day history.',
    priceMonthlyCents: 1900,
    priceYearlyCents: 19000,
    currency: 'USD',
    maxMonitors: 25,
    minCheckIntervalSec: 30,
    maxAgents: 5,
    maxApplications: 10,
    maxNetworkDevices: 10,
    maxAlertRules: 20,
    retentionDays: 30,
    allowSnmp: false,
    allowSecurityEvents: true,
    allowTelegram: true,
    allowWebhooks: true,
    allowReports: true,
    isCustom: false,
    isActive: true,
  },
  {
    name: 'Professional Team',
    tier: SubscriptionTier.PRO,
    description: 'Team operations with SNMPv3 network monitoring, escalations, and exports.',
    priceMonthlyCents: 4900,
    priceYearlyCents: 49000,
    currency: 'USD',
    maxMonitors: 100,
    minCheckIntervalSec: 30,
    maxAgents: 25,
    maxApplications: 50,
    maxNetworkDevices: 50,
    maxAlertRules: 100,
    retentionDays: 90,
    allowSnmp: true,
    allowSecurityEvents: true,
    allowTelegram: true,
    allowWebhooks: true,
    allowReports: true,
    isCustom: false,
    isActive: true,
  },
  {
    name: 'Business Scale',
    tier: SubscriptionTier.BUSINESS,
    description: 'High-volume telemetry, multi-step escalations, and long retention.',
    priceMonthlyCents: 14900,
    priceYearlyCents: 149000,
    currency: 'USD',
    maxMonitors: 500,
    minCheckIntervalSec: 15,
    maxAgents: 150,
    maxApplications: 250,
    maxNetworkDevices: 250,
    maxAlertRules: 500,
    retentionDays: 180,
    allowSnmp: true,
    allowSecurityEvents: true,
    allowTelegram: true,
    allowWebhooks: true,
    allowReports: true,
    isCustom: false,
    isActive: true,
  },
  {
    name: 'Enterprise Mission Critical',
    tier: SubscriptionTier.ENTERPRISE,
    description: 'Dedicated high-capacity allowances, custom terms, and 365-day retention.',
    priceMonthlyCents: 49900,
    priceYearlyCents: 499000,
    currency: 'USD',
    maxMonitors: 2500,
    minCheckIntervalSec: 10,
    maxAgents: 1000,
    maxApplications: 1000,
    maxNetworkDevices: 1000,
    maxAlertRules: 2000,
    retentionDays: 365,
    allowSnmp: true,
    allowSecurityEvents: true,
    allowTelegram: true,
    allowWebhooks: true,
    allowReports: true,
    isCustom: true,
    isActive: true,
  },
];

@Injectable()
export class EntitlementsService {
  private plansInitialized = false;

  constructor(private readonly prisma: PrismaService) {}

  async ensurePlansSeeded(): Promise<void> {
    if (this.plansInitialized) {
      const existingCount = await this.prisma.plan.count();
      if (existingCount >= DEFAULT_PLAN_DEFINITIONS.length) return;
    }

    for (const plan of DEFAULT_PLAN_DEFINITIONS) {
      await this.prisma.plan.upsert({
        where: { tier: plan.tier },
        update: {},
        create: plan,
      });
    }
    this.plansInitialized = true;
  }

  async listActivePlans(): Promise<PlanDto[]> {
    await this.ensurePlansSeeded();
    const plans = await this.prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { priceMonthlyCents: 'asc' },
    });

    return plans.map((p) => ({
      id: p.id,
      name: p.name,
      tier: p.tier as unknown as PlanDto['tier'],
      description: p.description,
      priceMonthlyCents: p.priceMonthlyCents,
      priceYearlyCents: p.priceYearlyCents,
      currency: p.currency,
      maxMonitors: p.maxMonitors,
      minCheckIntervalSec: p.minCheckIntervalSec,
      maxAgents: p.maxAgents,
      maxApplications: p.maxApplications,
      maxNetworkDevices: p.maxNetworkDevices,
      maxAlertRules: p.maxAlertRules,
      retentionDays: p.retentionDays,
      allowSnmp: p.allowSnmp,
      allowSecurityEvents: p.allowSecurityEvents,
      allowTelegram: p.allowTelegram,
      allowWebhooks: p.allowWebhooks,
      allowReports: p.allowReports,
      isCustom: p.isCustom,
    }));
  }

  async getOrProvisionSubscription(organizationId: string) {
    await this.ensurePlansSeeded();

    let sub = await this.prisma.subscription.findUnique({
      where: { organizationId },
      include: { plan: true },
    });

    if (!sub) {
      const freePlan = await this.prisma.plan.findUniqueOrThrow({
        where: { tier: SubscriptionTier.FREE },
      });
      const now = new Date();
      const periodEnd = new Date(now.getTime() + 30 * 24 * 3600 * 1000);

      sub = await this.prisma.subscription.upsert({
        where: { organizationId },
        update: {},
        create: {
          organizationId,
          planId: freePlan.id,
          provider: PaymentProvider.SANDBOX,
          billingInterval: BillingInterval.MONTHLY,
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
        },
        include: { plan: true },
      });
    }

    return sub;
  }

  async getUsageSnapshot(organizationId: string) {
    const sub = await this.getOrProvisionSubscription(organizationId);
    const [
      monitorsUsed,
      agentsUsed,
      appsUsed,
      networkDevicesUsed,
      alertRulesUsed,
    ] = await Promise.all([
      this.prisma.monitor.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.agent.count({
        where: {
          organizationId,
          deletedAt: null,
          status: { not: AgentStatus.REVOKED },
        },
      }),
      this.prisma.application.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.networkDevice.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.orgAlertRule.count({ where: { organizationId } }),
    ]);

    return {
      subscription: sub,
      usage: {
        monitorsUsed,
        monitorsLimit: sub.plan.maxMonitors,
        agentsUsed,
        agentsLimit: sub.plan.maxAgents,
        appsUsed,
        appsLimit: sub.plan.maxApplications,
        networkDevicesUsed,
        networkDevicesLimit: sub.plan.maxNetworkDevices,
        alertRulesUsed,
        alertRulesLimit: sub.plan.maxAlertRules,
      },
    };
  }

  async assertQuotaAvailable(
    organizationId: string,
    resource: QuotaResource,
  ): Promise<void> {
    const { subscription, usage } = await this.getUsageSnapshot(organizationId);

    if (
      subscription.status === SubscriptionStatus.CANCELED ||
      subscription.status === SubscriptionStatus.UNPAID
    ) {
      throw new ForbiddenException({
        code: ErrorCodes.QUOTA_EXCEEDED,
        message: 'Organization subscription is inactive. Please renew or select an active plan.',
      });
    }

    const checks: Record<QuotaResource, { used: number; limit: number; label: string }> = {
      monitor: {
        used: usage.monitorsUsed,
        limit: usage.monitorsLimit,
        label: 'monitors',
      },
      agent: {
        used: usage.agentsUsed,
        limit: usage.agentsLimit,
        label: 'agents',
      },
      application: {
        used: usage.appsUsed,
        limit: usage.appsLimit,
        label: 'applications',
      },
      network_device: {
        used: usage.networkDevicesUsed,
        limit: usage.networkDevicesLimit,
        label: 'network devices',
      },
      alert_rule: {
        used: usage.alertRulesUsed,
        limit: usage.alertRulesLimit,
        label: 'alert rules',
      },
    };

    const current = checks[resource];
    if (current.used >= current.limit) {
      throw new ForbiddenException({
        code: ErrorCodes.QUOTA_EXCEEDED,
        message: `Plan quota reached: ${current.used}/${current.limit} ${current.label} allowed on ${subscription.plan.name}. Upgrade your plan to add more.`,
      });
    }
  }

  async recordUsage(
    organizationId: string,
    metricKey: string,
    quantity: number,
    idempotencyKey: string,
  ): Promise<void> {
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

    try {
      await this.prisma.usageRecord.create({
        data: {
          organizationId,
          metricKey,
          quantity,
          periodStart,
          periodEnd,
          idempotencyKey,
          recordedAt: now,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return; // Idempotent duplicate ignored cleanly
      }
      throw err;
    }
  }
}
