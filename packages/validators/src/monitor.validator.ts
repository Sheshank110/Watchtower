import { z } from 'zod';
import {
  HttpMethod,
  MAX_MONITOR_INTERVAL_SECONDS,
  MAX_TIMEOUT_SECONDS,
  MIN_MONITOR_INTERVAL_SECONDS,
  MonitorType,
} from '@watchtower/shared';

export const createMonitorSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(150),
  type: z.nativeEnum(MonitorType),
  target: z.string().min(1, 'Target URL or host is required'),
  port: z.number().int().min(1).max(65535).optional(),
  intervalSeconds: z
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
    .default(60),
  timeoutSeconds: z.number().int().min(1).max(MAX_TIMEOUT_SECONDS).default(10),
  httpMethod: z.nativeEnum(HttpMethod).default(HttpMethod.GET),
  requestHeaders: z.record(z.string()).optional(),
  requestBody: z.string().optional(),
  activeAlertPolicyId: z.string().uuid().optional(),
});

export const updateMonitorSchema = createMonitorSchema.partial();

export type CreateMonitorDto = z.infer<typeof createMonitorSchema>;
export type UpdateMonitorDto = z.infer<typeof updateMonitorSchema>;
