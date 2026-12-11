import { z } from 'zod';
import {
  AgentStatus,
  DEFAULT_AGENT_HEARTBEAT_INTERVAL_SECONDS,
  DEFAULT_AGENT_METRICS_INTERVAL_SECONDS,
  DEFAULT_AGENT_MISSED_HEARTBEAT_THRESHOLD,
} from '@watchtower/shared';

const SAFE_NAME_PATTERN = /^[A-Za-z0-9_.@-]+$/;

export const createAgentEnrollmentTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Token name must be at least 2 characters')
    .max(100)
    .default('Production Host Token'),
  expiresInMinutes: z.coerce
    .number()
    .int()
    .min(5, 'Minimum expiration is 5 minutes')
    .max(10080, 'Maximum expiration is 7 days (10080 minutes)')
    .default(60),
  maxUses: z.coerce
    .number()
    .int()
    .min(1, 'Enrollment token must allow at least 1 use')
    .max(100, 'Enrollment token maxUses cannot exceed 100')
    .default(1),
});

export const agentDiskSummarySchema = z.object({
  device: z.string().max(128).optional(),
  type: z.string().max(64).optional(),
  name: z.string().max(128).optional(),
  sizeBytes: z.coerce.string(),
});

export const agentEnrollSchema = z.object({
  enrollmentToken: z.string().trim().min(10, 'Enrollment token is required').max(255),
  hostname: z.string().trim().min(1).max(255),
  platform: z.enum(['linux', 'win32', 'darwin']),
  osDistro: z.string().trim().min(1).max(100),
  osRelease: z.string().trim().min(1).max(100),
  architecture: z.string().trim().min(1).max(20),
  manufacturer: z.string().trim().max(128).optional().nullable(),
  deviceModel: z.string().trim().max(128).optional().nullable(),
  cpuModel: z.string().trim().max(255).optional().nullable(),
  cpuCores: z.coerce.number().int().positive().max(4096),
  totalMemoryBytes: z.coerce.string().regex(/^\d+$/),
  diskSummary: z.array(agentDiskSummarySchema).max(32).default([]),
  agentVersion: z.string().trim().min(1).max(30),
});

export const agentHeartbeatSchema = z.object({
  agentId: z.string().uuid(),
  hostname: z.string().trim().min(1).max(255),
  platform: z.enum(['linux', 'win32', 'darwin']),
  osDistro: z.string().trim().max(100),
  osRelease: z.string().trim().max(100),
  agentVersion: z.string().trim().max(30),
  status: z.enum([AgentStatus.ONLINE, AgentStatus.DEGRADED, AgentStatus.ERROR]),
  timestamp: z.string().datetime(),
  uptimeSeconds: z.number().nonnegative().optional().nullable(),
  queueDepth: z.number().int().min(0).max(100000).default(0),
  recoveredFromOffline: z.boolean().default(false),
  health: z
    .object({
      collectorErrors: z.number().int().min(0).default(0),
      memoryRssBytes: z.number().nonnegative().optional(),
      notes: z.string().max(500).optional().nullable(),
    })
    .optional(),
});

export const agentDiskMetricSchema = z.object({
  mount: z.string().max(255),
  filesystem: z.string().max(100).optional().nullable(),
  totalBytes: z.coerce.string().regex(/^\d+$/),
  usedBytes: z.coerce.string().regex(/^\d+$/),
  availableBytes: z.coerce.string().regex(/^\d+$/),
  utilizationPercent: z.number().min(0).max(100),
  supported: z.boolean().default(true),
  unsupportedReason: z.string().max(200).optional().nullable(),
});

export const agentNetworkMetricSchema = z.object({
  interfaceName: z.string().max(100),
  operState: z.string().max(40),
  rxBytesTotal: z.coerce.string().regex(/^\d+$/),
  txBytesTotal: z.coerce.string().regex(/^\d+$/),
  rxBytesPerSec: z.number().nonnegative().nullable(),
  txBytesPerSec: z.number().nonnegative().nullable(),
  rxPackets: z.coerce.string().regex(/^\d+$/).optional().nullable(),
  txPackets: z.coerce.string().regex(/^\d+$/).optional().nullable(),
  errors: z.number().int().nonnegative().optional().nullable(),
  dropped: z.number().int().nonnegative().optional().nullable(),
  counterResetDetected: z.boolean().default(false),
});

export const agentProcessMetricSchema = z.object({
  pid: z.number().int().nonnegative(),
  name: z.string().trim().min(1).max(255),
  cpuPercent: z.number().min(0).max(10000).nullable(),
  memoryPercent: z.number().min(0).max(100).nullable(),
  memoryBytes: z.coerce.string().regex(/^\d+$/).nullable(),
  state: z.string().max(40),
});

export const agentServiceMetricSchema = z.object({
  name: z.string().trim().min(1).max(150),
  displayName: z.string().max(200).optional().nullable(),
  status: z.string().max(50),
  activeState: z.string().max(50).optional().nullable(),
  supported: z.boolean().default(true),
  unsupportedReason: z.string().max(255).optional().nullable(),
});

export const agentMetricIngestSchema = z.object({
  agentId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(8).max(128),
  timestamp: z.string().datetime(),
  metrics: z.object({
    cpu: z.object({
      usagePercent: z.number().min(0).max(100).nullable(),
      logicalCores: z.number().int().positive(),
      physicalCores: z.number().int().positive().nullable(),
      loadAvg1m: z.number().nonnegative().nullable(),
      loadAvg5m: z.number().nonnegative().nullable(),
      loadAvg15m: z.number().nonnegative().nullable(),
      supported: z.boolean().default(true),
      unsupportedReason: z.string().max(200).optional().nullable(),
    }),
    memory: z.object({
      totalBytes: z.coerce.string().regex(/^\d+$/),
      usedBytes: z.coerce.string().regex(/^\d+$/),
      availableBytes: z.coerce.string().regex(/^\d+$/),
      utilizationPercent: z.number().min(0).max(100),
      swapTotalBytes: z.coerce.string().regex(/^\d+$/).optional().nullable(),
      swapUsedBytes: z.coerce.string().regex(/^\d+$/).optional().nullable(),
      supported: z.boolean().default(true),
    }),
    disks: z.array(agentDiskMetricSchema).max(64),
    networks: z.array(agentNetworkMetricSchema).max(64),
    processes: z.array(agentProcessMetricSchema).max(100).default([]),
    services: z.array(agentServiceMetricSchema).max(100).default([]),
    capabilities: z.record(z.unknown()).optional().nullable(),
  }),
});

export const updateAgentConfigSchema = z.object({
  heartbeatIntervalSeconds: z.coerce
    .number()
    .int()
    .min(10)
    .max(3600)
    .default(DEFAULT_AGENT_HEARTBEAT_INTERVAL_SECONDS)
    .optional(),
  metricsIntervalSeconds: z.coerce
    .number()
    .int()
    .min(10)
    .max(3600)
    .default(DEFAULT_AGENT_METRICS_INTERVAL_SECONDS)
    .optional(),
  missedHeartbeatThreshold: z.coerce
    .number()
    .int()
    .min(2)
    .max(20)
    .default(DEFAULT_AGENT_MISSED_HEARTBEAT_THRESHOLD)
    .optional(),
  monitoredProcesses: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(SAFE_NAME_PATTERN, 'Process name contains disallowed characters'),
    )
    .max(50)
    .optional(),
  monitoredServices: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(150)
        .regex(SAFE_NAME_PATTERN, 'Service name contains disallowed characters'),
    )
    .max(50)
    .optional(),
});

export const listAgentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(AgentStatus).optional(),
  search: z.string().trim().max(100).optional(),
});

export const listAgentMetricsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateAgentEnrollmentTokenDto = z.infer<typeof createAgentEnrollmentTokenSchema>;
export type AgentEnrollDto = z.infer<typeof agentEnrollSchema>;
export type AgentHeartbeatDto = z.infer<typeof agentHeartbeatSchema>;
export type AgentMetricIngestDto = z.infer<typeof agentMetricIngestSchema>;
export type UpdateAgentConfigDto = z.infer<typeof updateAgentConfigSchema>;
export type ListAgentsQueryDto = z.infer<typeof listAgentsQuerySchema>;
export type ListAgentMetricsQueryDto = z.infer<typeof listAgentMetricsQuerySchema>;
