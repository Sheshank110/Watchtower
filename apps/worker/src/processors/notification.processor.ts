import {
  IncidentStatus,
  NotificationChannelType,
  NotificationDeliveryStatus,
  PrismaClient,
} from '@watchtower/database';
import {
  decryptSecret,
  sendSignedWebhookNotification,
  sendTelegramNotification,
} from '@watchtower/monitoring';
import { EnvConfig } from '@watchtower/validators';
import { ProcessorStats, StructuredWorkerLogger } from './monitor-check.processor';

export interface NotificationDispatchJobPayload {
  organizationId: string;
  channelId: string;
  incidentId?: string;
  alertRuleId?: string;
  eventType: string;
  title: string;
  message: string;
  severity: string;
}

export async function processNotificationJob(
  prisma: PrismaClient,
  config: EnvConfig,
  payload: NotificationDispatchJobPayload,
  logger: StructuredWorkerLogger,
  stats?: ProcessorStats,
) {
  const channel = await prisma.notificationChannel.findFirst({
    where: {
      id: payload.channelId,
      organizationId: payload.organizationId,
    },
  });

  if (!channel || !channel.isEnabled) {
    if (stats) stats.jobsSkipped += 1;
    return { skipped: true };
  }

  const encKey = config.ENCRYPTION_KEY;
  const cfg = JSON.parse(decryptSecret(channel.configEnc, encKey)) as Record<
    string,
    unknown
  >;

  let status: NotificationDeliveryStatus = NotificationDeliveryStatus.SENT;
  let httpStatus: number | null = null;
  let lastError: string | null = null;

  if (channel.type === NotificationChannelType.WEBHOOK) {
    const secret = channel.secretEnc
      ? decryptSecret(channel.secretEnc, encKey)
      : 'fallback-signing-key';
    const out = await sendSignedWebhookNotification({
      url: String(cfg['url'] ?? ''),
      secret,
      eventType: payload.eventType,
      payload: {
        title: payload.title,
        message: payload.message,
        severity: payload.severity,
        incidentId: payload.incidentId ?? null,
      },
      allowPrivateNetworkTargets: config.ALLOW_PRIVATE_NETWORK_TARGETS,
    });
    httpStatus = out.httpStatus;
    if (!out.ok) {
      status = NotificationDeliveryStatus.FAILED;
      lastError = out.errorMessage;
    }
  } else if (channel.type === NotificationChannelType.TELEGRAM) {
    const out = await sendTelegramNotification({
      botToken: String(cfg['botToken'] ?? ''),
      chatId: String(cfg['chatId'] ?? ''),
      title: payload.title,
      message: payload.message,
      apiBaseUrl: config.TELEGRAM_API_BASE_URL,
      isTestFixture: Boolean(cfg['isTestFixture']),
    });
    httpStatus = out.httpStatus;
    if (!out.ok) {
      status = NotificationDeliveryStatus.FAILED;
      lastError = out.errorMessage;
    }
  } else {
    logger.info('worker_email_notification_logged', {
      channelId: channel.id,
      organizationId: payload.organizationId,
      title: payload.title,
    });
  }

  await prisma.notificationDelivery.create({
    data: {
      organizationId: payload.organizationId,
      channelId: channel.id,
      incidentId: payload.incidentId ?? null,
      alertRuleId: payload.alertRuleId ?? null,
      channelType: channel.type,
      eventType: payload.eventType,
      status,
      attemptCount: 1,
      httpStatus,
      lastError,
      payloadSummary: payload.title.slice(0, 250),
      deliveredAt: status === NotificationDeliveryStatus.SENT ? new Date() : null,
    },
  });

  if (stats) {
    stats.jobsProcessed += 1;
    stats.lastProcessedAt = new Date().toISOString();
  }

  return { skipped: false, status };
}

export async function runAlertEscalationCycle(
  prisma: PrismaClient,
  config: EnvConfig,
  logger: StructuredWorkerLogger,
) {
  const now = new Date();
  const dueStates = await prisma.alertEscalationState.findMany({
    where: {
      acknowledgedStop: false,
      resolvedStop: false,
      nextEscalationAt: { lte: now },
    },
    include: { incident: true, alertRule: true },
  });

  for (const state of dueStates) {
    if (
      state.incident.status === IncidentStatus.ACKNOWLEDGED ||
      state.incident.status === IncidentStatus.RESOLVED
    ) {
      await prisma.alertEscalationState.update({
        where: { id: state.id },
        data: {
          acknowledgedStop: state.incident.status === IncidentStatus.ACKNOWLEDGED,
          resolvedStop: state.incident.status === IncidentStatus.RESOLVED,
          nextEscalationAt: null,
        },
      });
      continue;
    }

    const channels = await prisma.notificationChannel.findMany({
      where: {
        organizationId: state.organizationId,
        id: { in: state.alertRule.escalationChannelIds },
        isEnabled: true,
      },
    });

    const nextStep = state.currentStep + 1;
    for (const ch of channels) {
      await processNotificationJob(
        prisma,
        config,
        {
          organizationId: state.organizationId,
          channelId: ch.id,
          incidentId: state.incidentId,
          alertRuleId: state.alertRuleId,
          eventType: `${state.alertRule.eventType}_ESCALATION_STEP_${nextStep}`,
          title: `[ESCALATION Step ${nextStep}] ${state.incident.title}`,
          message: `Incident remained unacknowledged past ${state.alertRule.escalationDelaySeconds}s escalation threshold.`,
          severity: state.incident.severity,
        },
        logger,
      );
    }

    await prisma.inAppNotification.create({
      data: {
        organizationId: state.organizationId,
        incidentId: state.incidentId,
        title: `Escalated (Step ${nextStep}): ${state.incident.title}`,
        message: 'Unacknowledged incident escalated to secondary responders.',
        severity: state.incident.severity,
        category: 'ESCALATION',
      },
    });

    const repeatMs =
      state.alertRule.repeatIntervalSeconds > 0
        ? state.alertRule.repeatIntervalSeconds * 1000
        : null;

    await prisma.alertEscalationState.update({
      where: { id: state.id },
      data: {
        currentStep: nextStep,
        lastNotifiedAt: now,
        nextEscalationAt: repeatMs ? new Date(now.getTime() + repeatMs) : null,
      },
    });
  }
}
