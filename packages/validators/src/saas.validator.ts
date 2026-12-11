import { z } from 'zod';
import {
  AlertEventType,
  BillingInterval,
  IncidentSeverity,
  IncidentStatus,
  NotificationChannelType,
  PaymentProvider,
  ReportFormat,
  SubscriptionTier,
} from '@watchtower/shared';

// ==========================================
// 1. INCIDENT MANAGEMENT & TIMELINE
// ==========================================

export const listPhase6IncidentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(IncidentStatus).optional(),
  severity: z.nativeEnum(IncidentSeverity).optional(),
  source: z.string().trim().max(40).optional(),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(['startedAt', 'lastObservedAt', 'severity', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  monitorId: z.string().uuid().optional(),
});

export const updateIncidentSchema = z.object({
  status: z.nativeEnum(IncidentStatus).optional(),
  severity: z.nativeEnum(IncidentSeverity).optional(),
  assignedToUserId: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  resolutionNotes: z.string().trim().max(2000).nullable().optional(),
});

export const createIncidentNoteSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  isInternal: z.boolean().default(true),
});

// ==========================================
// 2. NOTIFICATION CHANNELS & PREFERENCES
// ==========================================

export const createNotificationChannelSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal(NotificationChannelType.EMAIL),
    name: z.string().trim().min(2).max(100),
    isEnabled: z.boolean().default(true),
    events: z.array(z.string().trim().max(60)).default([]),
    emails: z.array(z.string().email()).min(1).max(20),
  }),
  z.object({
    type: z.literal(NotificationChannelType.TELEGRAM),
    name: z.string().trim().min(2).max(100),
    isEnabled: z.boolean().default(true),
    events: z.array(z.string().trim().max(60)).default([]),
    botToken: z.string().trim().min(10).max(200),
    chatId: z.string().trim().min(1).max(100),
    isTestFixture: z.boolean().default(false),
  }),
  z.object({
    type: z.literal(NotificationChannelType.WEBHOOK),
    name: z.string().trim().min(2).max(100),
    isEnabled: z.boolean().default(true),
    events: z.array(z.string().trim().max(60)).default([]),
    url: z.string().url().max(500),
    customHeaders: z.record(z.string().max(255)).optional(),
  }),
]);

export const updateNotificationPreferenceSchema = z.object({
  emailEnabled: z.boolean().optional(),
  telegramEnabled: z.boolean().optional(),
  webhookEnabled: z.boolean().optional(),
  inAppEnabled: z.boolean().optional(),
  minSeverity: z.nativeEnum(IncidentSeverity).optional(),
  mutedEventTypes: z.array(z.string().trim().max(60)).max(30).optional(),
});

// ==========================================
// 3. ALERT RULES, ESCALATION & MAINTENANCE
// ==========================================

export const createAlertRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(255).optional().nullable(),
  eventType: z.nativeEnum(AlertEventType),
  severity: z.nativeEnum(IncidentSeverity).default(IncidentSeverity.ERROR),
  enabled: z.boolean().default(true),
  conditions: z.record(z.unknown()).default({}),
  channelIds: z.array(z.string().uuid()).max(20).default([]),
  cooldownSeconds: z.coerce.number().int().min(30).max(86400).default(300),
  repeatIntervalSeconds: z.coerce.number().int().min(0).max(86400).default(0),
  escalationDelaySeconds: z.coerce.number().int().min(60).max(86400).default(900),
  escalationChannelIds: z.array(z.string().uuid()).max(20).default([]),
});

export const updateAlertRuleSchema = createAlertRuleSchema.partial();

export const createMaintenanceWindowSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(255).optional().nullable(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  monitorIds: z.array(z.string().uuid()).max(200).default([]),
});

// ==========================================
// 4. ANALYTICS & REPORTING
// ==========================================

export const analyticsQuerySchema = z.object({
  preset: z.enum(['24h', '7d', '30d', '90d', 'custom']).default('7d'),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  timezone: z.string().trim().min(1).max(60).default('UTC'),
});

export const createReportSchema = z.object({
  title: z.string().trim().min(2).max(150),
  reportType: z.enum(['UPTIME_SUMMARY', 'INCIDENT_AUDIT', 'EXECUTIVE_SLA_DISCLAIMER']).default('UPTIME_SUMMARY'),
  preset: z.enum(['24h', '7d', '30d', '90d', 'custom']).default('7d'),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  timezone: z.string().trim().min(1).max(60).default('UTC'),
});

export const exportFormatQuerySchema = z.object({
  format: z.nativeEnum(ReportFormat).default(ReportFormat.CSV),
});

// ==========================================
// 5. SUBSCRIPTIONS, CHECKOUT & BILLING
// ==========================================

export const createCheckoutSessionSchema = z.object({
  tier: z.nativeEnum(SubscriptionTier),
  billingInterval: z.nativeEnum(BillingInterval).default(BillingInterval.MONTHLY),
  provider: z.nativeEnum(PaymentProvider).default(PaymentProvider.SANDBOX),
  simulateOutcome: z.enum(['SUCCEED', 'FAIL']).optional(),
});

export const updateBillingProfileSchema = z.object({
  billingName: z.string().trim().min(2).max(120),
  billingEmail: z.string().email().max(255),
  taxId: z.string().trim().max(60).optional().nullable(),
  taxRatePercent: z.coerce.number().min(0).max(50).default(0),
  countryCode: z.string().trim().min(2).max(8).default('US'),
  addressLine: z.string().trim().max(255).optional().nullable(),
});

export type ListPhase6IncidentsQueryDto = z.infer<typeof listPhase6IncidentsQuerySchema>;
export type UpdateIncidentDto = z.infer<typeof updateIncidentSchema>;
export type CreateIncidentNoteDto = z.infer<typeof createIncidentNoteSchema>;
export type CreateNotificationChannelDto = z.infer<typeof createNotificationChannelSchema>;
export type UpdateNotificationPreferenceDto = z.infer<typeof updateNotificationPreferenceSchema>;
export type CreateAlertRuleDto = z.infer<typeof createAlertRuleSchema>;
export type UpdateAlertRuleDto = z.infer<typeof updateAlertRuleSchema>;
export type CreateMaintenanceWindowDto = z.infer<typeof createMaintenanceWindowSchema>;
export type AnalyticsQueryDto = z.infer<typeof analyticsQuerySchema>;
export type CreateReportDto = z.infer<typeof createReportSchema>;
export type ExportFormatQueryDto = z.infer<typeof exportFormatQuerySchema>;
export type CreateCheckoutSessionDto = z.infer<typeof createCheckoutSessionSchema>;
export type UpdateBillingProfileDto = z.infer<typeof updateBillingProfileSchema>;
