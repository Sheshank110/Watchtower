import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  BillingInterval,
  InvoiceStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
  SubscriptionTier,
} from '@watchtower/database';
import { generateSimplePdfBuffer } from '@watchtower/monitoring';
import {
  BillingInterval as SharedBillingInterval,
  ErrorCodes,
  InvoiceDto,
  PaymentDto,
  PaymentProvider as SharedPaymentProvider,
  PaymentStatus as SharedPaymentStatus,
  SubscriptionDto,
  SubscriptionStatus as SharedSubStatus,
  SubscriptionTier as SharedTier,
} from '@watchtower/shared';
import {
  CreateCheckoutSessionDto,
  UpdateBillingProfileDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { EntitlementsService } from './entitlements.service';
import {
  createProviderCheckoutSession,
  signStripeStyleWebhook,
  verifyRazorpayStyleWebhook,
  verifyStripeStyleWebhook,
} from './payment-gateway.adapter';

export interface BillingAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async listPlans() {
    return this.entitlements.listActivePlans();
  }

  async getSubscriptionView(organizationId: string) {
    const { subscription, usage } =
      await this.entitlements.getUsageSnapshot(organizationId);
    return {
      subscription: this.mapSubscriptionDto(subscription),
      usage,
    };
  }

  async getBillingOverview(organizationId: string) {
    const [subView, profile, invoices, payments] = await Promise.all([
      this.getSubscriptionView(organizationId),
      this.prisma.billingProfile.findUnique({ where: { organizationId } }),
      this.listInvoices(organizationId),
      this.listPayments(organizationId),
    ]);

    return {
      ...subView,
      billingProfile: profile
        ? {
            id: profile.id,
            organizationId: profile.organizationId,
            billingName: profile.billingName,
            billingEmail: profile.billingEmail,
            taxId: profile.taxId,
            taxRatePercent: profile.taxRatePercent,
            countryCode: profile.countryCode,
            addressLine: profile.addressLine,
          }
        : null,
      invoices,
      payments,
    };
  }

  async updateBillingProfile(params: {
    organizationId: string;
    userId: string;
    dto: UpdateBillingProfileDto;
    meta?: BillingAuditMeta;
  }) {
    const profile = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const saved = await tx.billingProfile.upsert({
        where: { organizationId: params.organizationId },
        create: {
          organizationId: params.organizationId,
          billingName: params.dto.billingName,
          billingEmail: params.dto.billingEmail,
          taxId: params.dto.taxId ?? null,
          taxRatePercent: params.dto.taxRatePercent,
          countryCode: params.dto.countryCode,
          addressLine: params.dto.addressLine ?? null,
        },
        update: {
          billingName: params.dto.billingName,
          billingEmail: params.dto.billingEmail,
          taxId: params.dto.taxId ?? null,
          taxRatePercent: params.dto.taxRatePercent,
          countryCode: params.dto.countryCode,
          addressLine: params.dto.addressLine ?? null,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'BILLING_PROFILE_UPDATED',
          entity: 'BillingProfile',
          entityId: saved.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: {
            countryCode: saved.countryCode,
            taxRatePercent: saved.taxRatePercent,
          },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return saved;
    });

    return profile;
  }

  async createCheckoutSession(params: {
    organizationId: string;
    userId: string;
    dto: CreateCheckoutSessionDto;
    meta?: BillingAuditMeta;
  }) {
    if (
      this.config.isProduction &&
      !this.config.allowSandboxPayments &&
      (params.dto.provider === SharedPaymentProvider.SANDBOX || params.dto.simulateOutcome)
    ) {
      throw new ForbiddenException({
        code: ErrorCodes.FORBIDDEN,
        message: 'Sandbox checkout simulation is disabled in production.',
      });
    }

    await this.entitlements.ensurePlansSeeded();
    const targetPlan = await this.prisma.plan.findUnique({
      where: { tier: params.dto.tier as unknown as SubscriptionTier },
    });
    if (!targetPlan || !targetPlan.isActive) {
      throw new NotFoundException({
        code: ErrorCodes.PLAN_NOT_FOUND,
        message: 'Requested subscription plan not found.',
      });
    }

    const currentSub = await this.entitlements.getOrProvisionSubscription(
      params.organizationId,
    );

    const amountCents =
      params.dto.billingInterval === SharedBillingInterval.YEARLY
        ? targetPlan.priceYearlyCents
        : targetPlan.priceMonthlyCents;

    // Free downgrade is allowed directly without payment gateway charge; existing resources preserved cleanly
    if (targetPlan.tier === SubscriptionTier.FREE || amountCents === 0) {
      const updated = await this.prisma.$transaction(async (tx) => {
        const sub = await tx.subscription.update({
          where: { id: currentSub.id },
          data: {
            planId: targetPlan.id,
            status: SubscriptionStatus.ACTIVE,
            cancelAtPeriodEnd: false,
            canceledAt: null,
            billingInterval: params.dto.billingInterval as unknown as BillingInterval,
          },
          include: { plan: true },
        });
        await this.auditService.log(
          {
            organizationId: params.organizationId,
            userId: params.userId,
            action: 'SUBSCRIPTION_CHANGED',
            entity: 'Subscription',
            entityId: sub.id,
            ipAddress: params.meta?.ipAddress,
            userAgent: params.meta?.userAgent,
            metadata: { tier: targetPlan.tier, billingInterval: sub.billingInterval },
          },
          tx,
        );
        return sub;
      });

      return {
        completedImmediately: true,
        subscription: this.mapSubscriptionDto(updated),
      };
    }

    const session = createProviderCheckoutSession({
      organizationId: params.organizationId,
      tier: params.dto.tier,
      billingInterval: params.dto.billingInterval,
      amountCents,
      currency: targetPlan.currency,
      provider: params.dto.provider,
      successUrl: `${this.config.appUrl}/billing/subscription?checkout=complete`,
      cancelUrl: `${this.config.appUrl}/billing/subscription?checkout=canceled`,
    });

    const payment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          organizationId: params.organizationId,
          subscriptionId: currentSub.id,
          provider: params.dto.provider as unknown as PaymentProvider,
          providerOrderId: session.providerOrderId,
          amountCents,
          currency: targetPlan.currency,
          status: PaymentStatus.PENDING,
          metadataJson: {
            targetPlanId: targetPlan.id,
            targetTier: targetPlan.tier,
            billingInterval: params.dto.billingInterval,
            initiatedByUserId: params.userId,
          } as Prisma.InputJsonValue,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'PAYMENT_CHECKOUT_CREATED',
          entity: 'Payment',
          entityId: created.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: {
            provider: created.provider,
            targetTier: targetPlan.tier,
            amountCents,
          },
        },
        tx,
      );

      return created;
    });

    // In explicit SANDBOX mode with simulateOutcome, execute signed internal webhook verification path
    if (
      params.dto.provider === SharedPaymentProvider.SANDBOX &&
      params.dto.simulateOutcome
    ) {
      const eventBody = JSON.stringify({
        id: `evt_sbx_${payment.id}`,
        type:
          params.dto.simulateOutcome === 'SUCCEED'
            ? 'payment.succeeded'
            : 'payment.failed',
        data: {
          providerOrderId: session.providerOrderId,
          providerPaymentId: `pay_sbx_${payment.id.slice(0, 12)}`,
          failureReason:
            params.dto.simulateOutcome === 'FAIL'
              ? 'Simulated sandbox payment declined'
              : undefined,
        },
      });
      const sig = signStripeStyleWebhook(eventBody, this.config.stripeWebhookSecret);
      await this.handlePaymentWebhook({
        provider: 'sandbox',
        rawBody: eventBody,
        signatureHeader: sig,
        parsedBody: JSON.parse(eventBody) as Record<string, unknown>,
      });
    }

    const latestSub = await this.entitlements.getOrProvisionSubscription(
      params.organizationId,
    );

    return {
      completedImmediately: false,
      checkoutSession: session,
      paymentId: payment.id,
      subscription: this.mapSubscriptionDto(latestSub),
    };
  }

  async cancelSubscription(params: {
    organizationId: string;
    userId: string;
    immediate?: boolean;
    meta?: BillingAuditMeta;
  }) {
    const sub = await this.entitlements.getOrProvisionSubscription(
      params.organizationId,
    );
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.subscription.update({
        where: { id: sub.id },
        data: params.immediate
          ? {
              status: SubscriptionStatus.CANCELED,
              canceledAt: now,
              cancelAtPeriodEnd: false,
            }
          : {
              cancelAtPeriodEnd: true,
              canceledAt: now,
            },
        include: { plan: true },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'SUBSCRIPTION_CANCELED',
          entity: 'Subscription',
          entityId: sub.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: { immediate: Boolean(params.immediate) },
        },
        tx,
      );

      return saved;
    });

    return this.mapSubscriptionDto(updated);
  }

  async handlePaymentWebhook(params: {
    provider: string;
    rawBody: string;
    signatureHeader?: string;
    parsedBody: Record<string, unknown>;
  }) {
    const normalized = params.provider.toLowerCase();
    let providerEnum: PaymentProvider;
    let isValid = false;

    if (normalized === 'stripe') {
      providerEnum = PaymentProvider.STRIPE;
      isValid = verifyStripeStyleWebhook(
        params.rawBody,
        params.signatureHeader,
        this.config.stripeWebhookSecret,
      );
    } else if (normalized === 'razorpay') {
      providerEnum = PaymentProvider.RAZORPAY;
      isValid = verifyRazorpayStyleWebhook(
        params.rawBody,
        params.signatureHeader,
        this.config.razorpayWebhookSecret,
      );
    } else if (normalized === 'sandbox') {
      if (this.config.isProduction && !this.config.allowSandboxPayments) {
        throw new ForbiddenException({
          code: ErrorCodes.FORBIDDEN,
          message: 'Sandbox payment webhooks are disabled in production.',
        });
      }
      providerEnum = PaymentProvider.SANDBOX;
      isValid = verifyStripeStyleWebhook(
        params.rawBody,
        params.signatureHeader,
        this.config.stripeWebhookSecret,
      );
    } else {
      throw new BadRequestException({
        code: ErrorCodes.BAD_REQUEST,
        message: `Unsupported payment provider "${params.provider}".`,
      });
    }

    if (!isValid) {
      throw new UnauthorizedException({
        code: ErrorCodes.WEBHOOK_SIGNATURE_INVALID,
        message: 'Invalid payment webhook cryptographic signature.',
      });
    }

    const externalEventId = String(params.parsedBody['id'] ?? '');
    const eventType = String(params.parsedBody['type'] ?? 'payment.succeeded');
    const data = (params.parsedBody['data'] ?? {}) as Record<string, unknown>;
    const providerOrderId = String(data['providerOrderId'] ?? '');
    const providerPaymentId = String(data['providerPaymentId'] ?? `pay_${externalEventId}`);

    if (!externalEventId || !providerOrderId) {
      throw new BadRequestException({
        code: ErrorCodes.VALIDATION_ERROR,
        message: 'Webhook payload missing external event id or providerOrderId.',
      });
    }

    // Strict webhook idempotency guard
    try {
      await this.prisma.paymentWebhookEvent.create({
        data: {
          provider: providerEnum,
          externalEventId,
          eventType,
          payloadSummaryJson: {
            providerOrderId,
            providerPaymentId,
          } as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return { received: true, idempotentDuplicate: true, processed: false };
      }
      throw err;
    }

    const payment = await this.prisma.payment.findFirst({
      where: { providerOrderId },
    });
    if (!payment) {
      return { received: true, idempotentDuplicate: false, processed: false };
    }

    const now = new Date();
    const meta = (payment.metadataJson ?? {}) as {
      targetPlanId?: string;
      billingInterval?: string;
    };

    if (eventType === 'payment.succeeded') {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.SUCCEEDED,
            providerPaymentId,
            paidAt: now,
          },
        });

        const periodDays = meta.billingInterval === 'YEARLY' ? 365 : 30;
        const periodEnd = new Date(now.getTime() + periodDays * 24 * 3600 * 1000);

        if (payment.subscriptionId && meta.targetPlanId) {
          await tx.subscription.update({
            where: { id: payment.subscriptionId },
            data: {
              planId: meta.targetPlanId,
              provider: providerEnum,
              billingInterval:
                meta.billingInterval === 'YEARLY'
                  ? BillingInterval.YEARLY
                  : BillingInterval.MONTHLY,
              status: SubscriptionStatus.ACTIVE,
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              cancelAtPeriodEnd: false,
              canceledAt: null,
            },
          });
        }

        const billingProfile = await tx.billingProfile.findUnique({
          where: { organizationId: payment.organizationId },
        });
        const taxRate = billingProfile?.taxRatePercent ?? 0;
        const taxCents = Math.round((payment.amountCents * taxRate) / 100);
        const totalCents = payment.amountCents + taxCents;
        const invoiceNumber = `INV-${now.getUTCFullYear()}-${payment.id.slice(0, 8).toUpperCase()}`;

        await tx.invoice.create({
          data: {
            organizationId: payment.organizationId,
            subscriptionId: payment.subscriptionId,
            paymentId: payment.id,
            invoiceNumber,
            status: InvoiceStatus.PAID,
            subtotalCents: payment.amountCents,
            taxRatePercent: taxRate,
            taxCents,
            totalCents,
            currency: payment.currency,
            periodStart: now,
            periodEnd,
            billingDetailsJson: (billingProfile
              ? {
                  billingName: billingProfile.billingName,
                  billingEmail: billingProfile.billingEmail,
                  taxId: billingProfile.taxId,
                  countryCode: billingProfile.countryCode,
                }
              : {}) as Prisma.InputJsonValue,
            issuedAt: now,
            paidAt: now,
          },
        });

        await this.auditService.log(
          {
            organizationId: payment.organizationId,
            action: 'PAYMENT_VERIFIED_AND_APPLIED',
            entity: 'Payment',
            entityId: payment.id,
            metadata: {
              provider: providerEnum,
              externalEventId,
              amountCents: totalCents,
            },
          },
          tx,
        );
      });
    } else if (eventType === 'payment.failed') {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.FAILED,
            failureReason: String(data['failureReason'] ?? 'Payment declined by provider'),
          },
        });

        if (payment.subscriptionId) {
          await tx.subscription.update({
            where: { id: payment.subscriptionId },
            data: {
              status: SubscriptionStatus.PAST_DUE,
              gracePeriodEndsAt: new Date(now.getTime() + 7 * 24 * 3600 * 1000),
            },
          });
        }

        await this.auditService.log(
          {
            organizationId: payment.organizationId,
            action: 'PAYMENT_FAILED',
            entity: 'Payment',
            entityId: payment.id,
            metadata: { provider: providerEnum, externalEventId },
          },
          tx,
        );
      });
    }

    return { received: true, idempotentDuplicate: false, processed: true };
  }

  async listInvoices(organizationId: string): Promise<InvoiceDto[]> {
    const rows = await this.prisma.invoice.findMany({
      where: { organizationId },
      orderBy: { issuedAt: 'desc' },
      take: 50,
    });

    return rows.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      organizationId: inv.organizationId,
      status: inv.status as InvoiceDto['status'],
      subtotalCents: inv.subtotalCents,
      taxRatePercent: inv.taxRatePercent,
      taxCents: inv.taxCents,
      totalCents: inv.totalCents,
      currency: inv.currency,
      periodStart: inv.periodStart.toISOString(),
      periodEnd: inv.periodEnd.toISOString(),
      issuedAt: inv.issuedAt.toISOString(),
      paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
    }));
  }

  async listPayments(organizationId: string): Promise<PaymentDto[]> {
    const rows = await this.prisma.payment.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return rows.map((p) => ({
      id: p.id,
      organizationId: p.organizationId,
      provider: p.provider as unknown as SharedPaymentProvider,
      providerOrderId: p.providerOrderId,
      providerPaymentId: p.providerPaymentId,
      amountCents: p.amountCents,
      currency: p.currency,
      status: p.status as unknown as SharedPaymentStatus,
      failureReason: p.failureReason,
      paidAt: p.paidAt ? p.paidAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  async downloadInvoicePdf(organizationId: string, invoiceId: string) {
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId },
    });
    if (!inv) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Invoice not found.',
      });
    }

    const lines = [
      'WATCHTOWER INFRASTRUCTURE MONITORING INVOICE',
      `Invoice Number: ${inv.invoiceNumber}`,
      `Status: ${inv.status}`,
      `Issued: ${inv.issuedAt.toISOString()}`,
      `Billing Period: ${inv.periodStart.toISOString().slice(0, 10)} to ${inv.periodEnd.toISOString().slice(0, 10)}`,
      `Subtotal: ${(inv.subtotalCents / 100).toFixed(2)} ${inv.currency}`,
      `Tax (${inv.taxRatePercent}%): ${(inv.taxCents / 100).toFixed(2)} ${inv.currency}`,
      `Total Paid: ${(inv.totalCents / 100).toFixed(2)} ${inv.currency}`,
    ];
    return {
      filename: `${inv.invoiceNumber}.pdf`,
      buffer: generateSimplePdfBuffer(lines),
    };
  }

  private mapSubscriptionDto(sub: {
    id: string;
    organizationId: string;
    status: string;
    billingInterval: string;
    provider: string;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd: boolean;
    gracePeriodEndsAt: Date | null;
    trialEndsAt: Date | null;
    canceledAt: Date | null;
    plan: {
      id: string;
      name: string;
      tier: string;
      description: string | null;
      priceMonthlyCents: number;
      priceYearlyCents: number;
      currency: string;
      maxMonitors: number;
      minCheckIntervalSec: number;
      maxAgents: number;
      maxApplications: number;
      maxNetworkDevices: number;
      maxAlertRules: number;
      retentionDays: number;
      allowSnmp: boolean;
      allowSecurityEvents: boolean;
      allowTelegram: boolean;
      allowWebhooks: boolean;
      allowReports: boolean;
      isCustom: boolean;
    };
  }): SubscriptionDto {
    return {
      id: sub.id,
      organizationId: sub.organizationId,
      plan: {
        ...sub.plan,
        tier: sub.plan.tier as unknown as SharedTier,
      },
      status: sub.status as unknown as SharedSubStatus,
      billingInterval: sub.billingInterval as unknown as SharedBillingInterval,
      provider: sub.provider as unknown as SharedPaymentProvider,
      currentPeriodStart: sub.currentPeriodStart.toISOString(),
      currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      gracePeriodEndsAt: sub.gracePeriodEndsAt?.toISOString() ?? null,
      trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
      canceledAt: sub.canceledAt?.toISOString() ?? null,
    };
  }
}
