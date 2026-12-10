import { z } from 'zod';
import {
  DEFAULT_FAILURE_THRESHOLD,
  DEFAULT_MONITOR_INTERVAL_SECONDS,
  DEFAULT_RECOVERY_THRESHOLD,
  DEFAULT_SSL_EXPIRY_WARNING_DAYS,
  DEFAULT_TIMEOUT_MS,
  DnsRecordType,
  IncidentStatus,
  MAX_MONITOR_INTERVAL_SECONDS,
  MAX_TIMEOUT_MS,
  MIN_MONITOR_INTERVAL_SECONDS,
  MIN_TIMEOUT_MS,
  MonitorStatus,
  MonitorType,
} from '@watchtower/shared';

const BASE_MONITOR_TYPES = [
  MonitorType.HTTP,
  MonitorType.HTTPS,
  MonitorType.API,
  MonitorType.SSL_CERTIFICATE,
  MonitorType.DNS,
  MonitorType.TCP_PORT,
] as const;

export const monitorBaseSchema = z.object({
  name: z.string().trim().min(2, 'Monitor name must be at least 2 characters').max(150),
  type: z.enum(BASE_MONITOR_TYPES),
  target: z.string().trim().min(1, 'Target URL or hostname is required').max(2048),
  port: z.coerce.number().int().min(1).max(65535).optional().nullable(),
  intervalSeconds: z.coerce
    .number()
    .int()
    .min(
      MIN_MONITOR_INTERVAL_SECONDS,
      `Interval must be at least ${MIN_MONITOR_INTERVAL_SECONDS} seconds`,
    )
    .max(
      MAX_MONITOR_INTERVAL_SECONDS,
      `Interval cannot exceed ${MAX_MONITOR_INTERVAL_SECONDS} seconds`,
    )
    .default(DEFAULT_MONITOR_INTERVAL_SECONDS),
  timeoutMs: z.coerce
    .number()
    .int()
    .min(MIN_TIMEOUT_MS, `Timeout must be at least ${MIN_TIMEOUT_MS}ms`)
    .max(MAX_TIMEOUT_MS, `Timeout cannot exceed ${MAX_TIMEOUT_MS}ms`)
    .default(DEFAULT_TIMEOUT_MS),
  enabled: z.boolean().default(true),
  expectedStatusCodes: z
    .array(z.coerce.number().int().min(100).max(599))
    .min(1)
    .max(20)
    .default([200]),
  followRedirects: z.boolean().default(false),
  failureThreshold: z.coerce
    .number()
    .int()
    .min(1, 'Failure threshold must be at least 1')
    .max(20, 'Failure threshold cannot exceed 20')
    .default(DEFAULT_FAILURE_THRESHOLD),
  recoveryThreshold: z.coerce
    .number()
    .int()
    .min(1, 'Recovery threshold must be at least 1')
    .max(20, 'Recovery threshold cannot exceed 20')
    .default(DEFAULT_RECOVERY_THRESHOLD),
  dnsRecordType: z.nativeEnum(DnsRecordType).optional().nullable(),
  expectedDnsValues: z.array(z.string().trim().min(1).max(512)).max(20).optional().default([]),
  sslExpiryWarningDays: z.coerce
    .number()
    .int()
    .min(1)
    .max(365)
    .default(DEFAULT_SSL_EXPIRY_WARNING_DAYS),
  authorizedTargetConfirmed: z.boolean().refine((val) => val === true, {
    message: 'You must confirm ownership or authorization to monitor this target',
  }),
});

function validateMonitorTargetRules(
  data: {
    type?: (typeof BASE_MONITOR_TYPES)[number];
    target?: string;
    port?: number | null;
    dnsRecordType?: DnsRecordType | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (!data.type || !data.target) return;

  if (
    data.type === MonitorType.HTTP ||
    data.type === MonitorType.HTTPS ||
    data.type === MonitorType.API
  ) {
    try {
      const parsed = new URL(data.target);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['target'],
          message: 'HTTP, HTTPS, and API monitors require http:// or https:// URLs',
        });
      }
      if (data.type === MonitorType.HTTPS && parsed.protocol !== 'https:') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['target'],
          message: 'HTTPS monitor type requires an https:// URL',
        });
      }
      if (parsed.username || parsed.password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['target'],
          message: 'Target URLs must not contain embedded credentials',
        });
      }
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['target'],
        message: 'Target must be a valid HTTP or HTTPS URL',
      });
    }
  }

  if (data.type === MonitorType.TCP_PORT && (!data.port || data.port < 1 || data.port > 65535)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['port'],
      message: 'TCP monitors require a valid port between 1 and 65535',
    });
  }

  if (data.type === MonitorType.DNS && !data.dnsRecordType) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['dnsRecordType'],
      message: 'DNS monitors require a DNS record type (A, AAAA, CNAME, MX, TXT)',
    });
  }
}

export const createMonitorSchema = monitorBaseSchema.superRefine(validateMonitorTargetRules);

export const updateMonitorSchema = monitorBaseSchema
  .omit({ authorizedTargetConfirmed: true })
  .partial()
  .superRefine(validateMonitorTargetRules);

export const testMonitorSchema = monitorBaseSchema
  .pick({
    type: true,
    target: true,
    port: true,
    timeoutMs: true,
    expectedStatusCodes: true,
    followRedirects: true,
    dnsRecordType: true,
    expectedDnsValues: true,
    sslExpiryWarningDays: true,
    authorizedTargetConfirmed: true,
  })
  .superRefine(validateMonitorTargetRules);

export const listMonitorsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(MonitorStatus).optional(),
  type: z.enum(BASE_MONITOR_TYPES).optional(),
  search: z.string().trim().max(100).optional(),
});

export const listMonitorChecksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const listIncidentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(IncidentStatus).optional(),
  monitorId: z.string().uuid().optional(),
});

export const createDomainVerificationSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/,
      'Enter a valid fully qualified domain name (e.g., api.example.com)',
    )
    .max(253),
});

export type CreateMonitorDto = z.infer<typeof createMonitorSchema>;
export type UpdateMonitorDto = z.infer<typeof updateMonitorSchema>;
export type TestMonitorDto = z.infer<typeof testMonitorSchema>;
export type ListMonitorsQueryDto = z.infer<typeof listMonitorsQuerySchema>;
export type ListMonitorChecksQueryDto = z.infer<typeof listMonitorChecksQuerySchema>;
export type ListIncidentsQueryDto = z.infer<typeof listIncidentsQuerySchema>;
export type CreateDomainVerificationDto = z.infer<typeof createDomainVerificationSchema>;
