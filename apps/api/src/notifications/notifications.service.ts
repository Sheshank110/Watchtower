import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  NotificationChannelType,
  NotificationDeliveryStatus,
  Prisma,
} from '@watchtower/database';
import {
  decryptSecret,
  encryptSecret,
  sendSignedWebhookNotification,
  sendTelegramNotification,
  validateWebhookDestination,
} from '@watchtower/monitoring';
import {
  ErrorCodes,
  InAppNotificationDto,
  NotificationChannelDto,
  NotificationChannelType as SharedChannelType,
  NotificationPreferenceDto,
  PaginationMeta,
} from '@watchtower/shared';
import {
  CreateNotificationChannelDto,
  UpdateNotificationPreferenceDto,
} from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { generateBase62, sha256Hash } from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { EmailService } from '../email/email.service';
import { EventsGateway } from '../events/events.gateway';

export interface NotificationAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

const SEVERITY_RANK: Record<string, number> = {
  INFO: 1,
  LOW: 2,
  MEDIUM: 3,
  WARNING: 3,
  HIGH: 4,
  ERROR: 4,
  CRITICAL: 5,
};

function mapChannelDto(row: {
  id: string;
  organizationId: string;
  name: string;
  type: string;
  isEnabled: boolean;
  secretPrefix: string | null;
  eventsJson: unknown;
  lastTestedAt: Date | null;
  lastTestStatus: string | null;
  createdAt: Date;
  updatedAt: Date;
}): NotificationChannelDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    type: row.type as SharedChannelType,
    isEnabled: row.isEnabled,
    secretPrefix: row.secretPrefix,
    events: Array.isArray(row.eventsJson) ? (row.eventsJson as string[]) : [],
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastTestStatus: row.lastTestStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
    @Optional() private readonly eventsGateway?: EventsGateway,
  ) {}

  async createChannel(params: {
    organizationId: string;
    userId: string;
    dto: CreateNotificationChannelDto;
    meta?: NotificationAuditMeta;
  }): Promise<{ channel: NotificationChannelDto; rawWebhookSecret?: string }> {
    const encKey = this.config.encryptionKey;
    let rawWebhookSecret: string | undefined;
    let secretHash: string | null = null;
    let secretPrefix: string | null = null;
    let secretEnc: string | null = null;
    let configPayload: Record<string, unknown> = {};

    if (params.dto.type === SharedChannelType.EMAIL) {
      configPayload = { emails: params.dto.emails };
    } else if (params.dto.type === SharedChannelType.TELEGRAM) {
      configPayload = {
        botToken: params.dto.botToken,
        chatId: params.dto.chatId,
        isTestFixture: params.dto.isTestFixture,
      };
      secretPrefix = `${params.dto.botToken.slice(0, 6)}...`;
    } else if (params.dto.type === SharedChannelType.WEBHOOK) {
      try {
        await validateWebhookDestination(
          params.dto.url,
          this.config.allowPrivateNetworkTargets,
        );
      } catch (err) {
        throw new BadRequestException({
          code: ErrorCodes.TARGET_VALIDATION_FAILED,
          message: (err as Error).message,
        });
      }

      rawWebhookSecret = `wt_whsec_${generateBase62(32)}`;
      secretPrefix = rawWebhookSecret.slice(0, 14);
      secretHash = sha256Hash(rawWebhookSecret);
      secretEnc = encryptSecret(rawWebhookSecret, encKey);
      configPayload = {
        url: params.dto.url,
        customHeaders: params.dto.customHeaders ?? {},
      };
    }

    const configEnc = encryptSecret(JSON.stringify(configPayload), encKey);

    const created = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const row = await tx.notificationChannel.create({
        data: {
          organizationId: params.organizationId,
          name: params.dto.name,
          type: params.dto.type as unknown as NotificationChannelType,
          configEnc,
          secretHash,
          secretPrefix,
          secretEnc,
          eventsJson: params.dto.events as Prisma.InputJsonValue,
          isEnabled: params.dto.isEnabled,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'NOTIFICATION_CHANNEL_CREATED',
          entity: 'NotificationChannel',
          entityId: row.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: { type: row.type, name: row.name },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return row;
    });

    return {
      channel: mapChannelDto(created),
      ...(rawWebhookSecret ? { rawWebhookSecret } : {}),
    };
  }

  async listChannels(organizationId: string): Promise<NotificationChannelDto[]> {
    const rows = await this.prisma.notificationChannel.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapChannelDto);
  }

  async rotateWebhookSecret(params: {
    organizationId: string;
    channelId: string;
    userId: string;
    meta?: NotificationAuditMeta;
  }) {
    const existing = await this.prisma.notificationChannel.findFirst({
      where: {
        id: params.channelId,
        organizationId: params.organizationId,
        type: NotificationChannelType.WEBHOOK,
      },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NOTIFICATION_CHANNEL_NOT_FOUND,
        message: 'Webhook notification channel not found.',
      });
    }

    const rawWebhookSecret = `wt_whsec_${generateBase62(32)}`;
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.notificationChannel.update({
        where: { id: existing.id },
        data: {
          secretHash: sha256Hash(rawWebhookSecret),
          secretPrefix: rawWebhookSecret.slice(0, 14),
          secretEnc: encryptSecret(rawWebhookSecret, this.config.encryptionKey),
        },
      });
      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'WEBHOOK_SECRET_ROTATED',
          entity: 'NotificationChannel',
          entityId: existing.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx,
      );
      return row;
    });

    return { channel: mapChannelDto(updated), rawWebhookSecret };
  }

  async deleteChannel(params: {
    organizationId: string;
    channelId: string;
    userId: string;
    meta?: NotificationAuditMeta;
  }) {
    const existing = await this.prisma.notificationChannel.findFirst({
      where: { id: params.channelId, organizationId: params.organizationId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NOTIFICATION_CHANNEL_NOT_FOUND,
        message: 'Notification channel not found.',
      });
    }

    await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      await tx.notificationChannel.delete({ where: { id: existing.id } });
      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'NOTIFICATION_CHANNEL_DELETED',
          entity: 'NotificationChannel',
          entityId: existing.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx as unknown as Prisma.TransactionClient,
      );
    });

    return { deleted: true, channelId: existing.id };
  }

  async testChannel(params: {
    organizationId: string;
    channelId: string;
    userId: string;
  }) {
    const channel = await this.prisma.notificationChannel.findFirst({
      where: { id: params.channelId, organizationId: params.organizationId },
    });
    if (!channel) {
      throw new NotFoundException({
        code: ErrorCodes.NOTIFICATION_CHANNEL_NOT_FOUND,
        message: 'Notification channel not found.',
      });
    }

    const result = await this.dispatchSingleChannel({
      organizationId: params.organizationId,
      channel,
      eventType: 'CHANNEL_TEST',
      title: 'Watchtower Test Alert',
      message: `Test notification triggered for channel "${channel.name}".`,
      severity: 'INFO',
    });

    await this.prisma.notificationChannel.update({
      where: { id: channel.id },
      data: {
        lastTestedAt: new Date(),
        lastTestStatus: result.status,
      },
    });

    return result;
  }

  async dispatchSingleChannel(params: {
    organizationId: string;
    channel: {
      id: string;
      name: string;
      type: NotificationChannelType;
      configEnc: string;
      secretEnc: string | null;
      isEnabled: boolean;
    };
    incidentId?: string;
    alertRuleId?: string;
    eventType: string;
    title: string;
    message: string;
    severity: string;
    payload?: Record<string, unknown>;
  }) {
    const encKey = this.config.encryptionKey;
    const cfg = JSON.parse(decryptSecret(params.channel.configEnc, encKey)) as Record<
      string,
      unknown
    >;

    let status: NotificationDeliveryStatus = NotificationDeliveryStatus.SENT;
    let httpStatus: number | null = null;
    let lastError: string | null = null;

    if (!params.channel.isEnabled) {
      status = NotificationDeliveryStatus.SKIPPED;
      lastError = 'Channel disabled';
    } else if (params.channel.type === NotificationChannelType.EMAIL) {
      const emails = Array.isArray(cfg['emails']) ? (cfg['emails'] as string[]) : [];
      for (const recipient of emails) {
        const res = await this.emailService.sendEmail({
          to: recipient,
          subject: `[Watchtower ${params.severity}] ${params.title}`,
          text: `${params.title}\n\nEvent: ${params.eventType}\nSeverity: ${params.severity}\n\n${params.message}`,
          html: `<div style="font-family:Inter,Arial,sans-serif;padding:20px;"><h2>${params.title}</h2><p><strong>Event:</strong> ${params.eventType} | <strong>Severity:</strong> ${params.severity}</p><p>${params.message}</p></div>`,
        });
        if (!res.delivered) {
          status = NotificationDeliveryStatus.FAILED;
          lastError = res.error ?? 'Email delivery failed';
        }
      }
    } else if (params.channel.type === NotificationChannelType.TELEGRAM) {
      const out = await sendTelegramNotification({
        botToken: String(cfg['botToken'] ?? ''),
        chatId: String(cfg['chatId'] ?? ''),
        title: params.title,
        message: params.message,
        apiBaseUrl: this.config.telegramApiBaseUrl,
        isTestFixture: Boolean(cfg['isTestFixture']),
      });
      httpStatus = out.httpStatus;
      if (!out.ok) {
        status = NotificationDeliveryStatus.FAILED;
        lastError = out.errorMessage;
      }
    } else if (params.channel.type === NotificationChannelType.WEBHOOK) {
      const secret = params.channel.secretEnc
        ? decryptSecret(params.channel.secretEnc, encKey)
        : 'fallback-signing-key';
      const out = await sendSignedWebhookNotification({
        url: String(cfg['url'] ?? ''),
        secret,
        eventType: params.eventType,
        payload: {
          title: params.title,
          message: params.message,
          severity: params.severity,
          incidentId: params.incidentId ?? null,
          ...(params.payload ?? {}),
        },
        customHeaders: (cfg['customHeaders'] as Record<string, string>) ?? undefined,
        allowPrivateNetworkTargets: this.config.allowPrivateNetworkTargets,
      });
      httpStatus = out.httpStatus;
      if (!out.ok) {
        status = NotificationDeliveryStatus.FAILED;
        lastError = out.errorMessage;
      }
    }

    const delivery = await this.prisma.notificationDelivery.create({
      data: {
        organizationId: params.organizationId,
        channelId: params.channel.id,
        incidentId: params.incidentId ?? null,
        alertRuleId: params.alertRuleId ?? null,
        channelType: params.channel.type,
        eventType: params.eventType,
        status,
        attemptCount: 1,
        httpStatus,
        lastError,
        payloadSummary: params.title.slice(0, 250),
        deliveredAt: status === NotificationDeliveryStatus.SENT ? new Date() : null,
      },
    });

    return {
      deliveryId: delivery.id,
      status: delivery.status,
      httpStatus: delivery.httpStatus,
      lastError: delivery.lastError,
    };
  }

  async createInAppNotification(params: {
    organizationId: string;
    userId?: string | null;
    incidentId?: string | null;
    title: string;
    message: string;
    severity?: string;
    category?: string;
  }): Promise<InAppNotificationDto> {
    const row = await this.prisma.inAppNotification.create({
      data: {
        organizationId: params.organizationId,
        userId: params.userId ?? null,
        incidentId: params.incidentId ?? null,
        title: params.title,
        message: params.message,
        severity: params.severity ?? 'INFO',
        category: params.category ?? 'ALERT',
      },
    });

    const dto: InAppNotificationDto = {
      id: row.id,
      organizationId: row.organizationId,
      userId: row.userId,
      incidentId: row.incidentId,
      title: row.title,
      message: row.message,
      severity: row.severity,
      category: row.category,
      isRead: row.isRead,
      readAt: row.readAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };

    this.eventsGateway?.emitToOrganization(
      params.organizationId,
      'notification:created',
      { notification: dto },
    );

    return dto;
  }

  async listInAppNotifications(
    organizationId: string,
    userId: string,
    page = 1,
    limit = 25,
  ): Promise<{ notifications: InAppNotificationDto[]; unreadCount: number; meta: PaginationMeta }> {
    const where: Prisma.InAppNotificationWhereInput = {
      organizationId,
      OR: [{ userId }, { userId: null }],
    };
    const skip = (page - 1) * limit;

    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.inAppNotification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.inAppNotification.count({ where }),
      this.prisma.inAppNotification.count({ where: { ...where, isRead: false } }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      notifications: rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        userId: r.userId,
        incidentId: r.incidentId,
        title: r.title,
        message: r.message,
        severity: r.severity,
        category: r.category,
        isRead: r.isRead,
        readAt: r.readAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      unreadCount,
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async markNotificationRead(
    organizationId: string,
    userId: string,
    notificationId: string,
  ) {
    const row = await this.prisma.inAppNotification.findFirst({
      where: {
        id: notificationId,
        organizationId,
        OR: [{ userId }, { userId: null }],
      },
    });
    if (!row) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Notification not found.',
      });
    }

    const updated = await this.prisma.inAppNotification.update({
      where: { id: row.id },
      data: { isRead: true, readAt: row.readAt ?? new Date() },
    });
    return { id: updated.id, isRead: updated.isRead };
  }

  async markAllRead(organizationId: string, userId: string) {
    const res = await this.prisma.inAppNotification.updateMany({
      where: {
        organizationId,
        isRead: false,
        OR: [{ userId }, { userId: null }],
      },
      data: { isRead: true, readAt: new Date() },
    });
    return { updatedCount: res.count };
  }

  async listDeliveries(organizationId: string, page = 1, limit = 25) {
    const skip = (page - 1) * limit;
    const where: Prisma.NotificationDeliveryWhereInput = { organizationId };

    const [rows, total] = await Promise.all([
      this.prisma.notificationDelivery.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { channel: { select: { name: true } } },
      }),
      this.prisma.notificationDelivery.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      deliveries: rows.map((d) => ({
        id: d.id,
        channelId: d.channelId,
        channelName: d.channel?.name ?? d.channelType,
        channelType: d.channelType,
        incidentId: d.incidentId,
        eventType: d.eventType,
        status: d.status,
        attemptCount: d.attemptCount,
        httpStatus: d.httpStatus,
        lastError: d.lastError,
        payloadSummary: d.payloadSummary,
        deliveredAt: d.deliveredAt?.toISOString() ?? null,
        createdAt: d.createdAt.toISOString(),
      })),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async getPreferences(
    organizationId: string,
    userId: string,
  ): Promise<NotificationPreferenceDto> {
    let pref = await this.prisma.notificationPreference.findFirst({
      where: { organizationId, userId },
    });
    if (!pref) {
      pref = await this.prisma.notificationPreference.create({
        data: { organizationId, userId },
      });
    }
    return {
      id: pref.id,
      organizationId: pref.organizationId,
      userId: pref.userId,
      emailEnabled: pref.emailEnabled,
      telegramEnabled: pref.telegramEnabled,
      webhookEnabled: pref.webhookEnabled,
      inAppEnabled: pref.inAppEnabled,
      minSeverity: pref.minSeverity,
      mutedEventTypes: pref.mutedEventTypes,
    };
  }

  async updatePreferences(
    organizationId: string,
    userId: string,
    dto: UpdateNotificationPreferenceDto,
  ): Promise<NotificationPreferenceDto> {
    const existing = await this.prisma.notificationPreference.findFirst({
      where: { organizationId, userId },
    });

    const saved = existing
      ? await this.prisma.notificationPreference.update({
          where: { id: existing.id },
          data: dto,
        })
      : await this.prisma.notificationPreference.create({
          data: {
            organizationId,
            userId,
            emailEnabled: dto.emailEnabled ?? true,
            telegramEnabled: dto.telegramEnabled ?? true,
            webhookEnabled: dto.webhookEnabled ?? true,
            inAppEnabled: dto.inAppEnabled ?? true,
            minSeverity: dto.minSeverity ?? 'INFO',
            mutedEventTypes: dto.mutedEventTypes ?? [],
          },
        });

    return {
      id: saved.id,
      organizationId: saved.organizationId,
      userId: saved.userId,
      emailEnabled: saved.emailEnabled,
      telegramEnabled: saved.telegramEnabled,
      webhookEnabled: saved.webhookEnabled,
      inAppEnabled: saved.inAppEnabled,
      minSeverity: saved.minSeverity,
      mutedEventTypes: saved.mutedEventTypes,
    };
  }

  shouldAllowByPreference(
    pref: NotificationPreferenceDto | null,
    channelType: NotificationChannelType,
    eventType: string,
    severity: string,
  ): boolean {
    if (!pref) return true;
    if (pref.mutedEventTypes.includes(eventType)) return false;
    const minRank = SEVERITY_RANK[pref.minSeverity] ?? 1;
    const eventRank = SEVERITY_RANK[severity] ?? 1;
    if (eventRank < minRank) return false;

    if (channelType === NotificationChannelType.EMAIL) return pref.emailEnabled;
    if (channelType === NotificationChannelType.TELEGRAM) return pref.telegramEnabled;
    if (channelType === NotificationChannelType.WEBHOOK) return pref.webhookEnabled;
    return true;
  }
}
