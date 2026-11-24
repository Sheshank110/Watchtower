import { z } from 'zod';

export const agentEnrollSchema = z.object({
  enrollmentToken: z.string().min(1, 'Enrollment token is required'),
  hostname: z.string().min(1).max(255),
  platform: z.enum(['linux', 'win32', 'darwin']),
  osDistro: z.string().max(100),
  osRelease: z.string().max(100),
  architecture: z.string().max(20),
  cpuModel: z.string().max(255).optional(),
  cpuCores: z.number().int().positive(),
  totalMemoryBytes: z.coerce.string(),
  agentVersion: z.string().max(30),
});

export const agentMetricIngestSchema = z.object({
  agentId: z.string().uuid(),
  timestamp: z.string().datetime(),
  metrics: z.object({
    cpu: z.object({
      usagePercent: z.number().min(0).max(100),
      tempCelsius: z.number().optional(),
      loadAvg: z.tuple([z.number(), z.number(), z.number()]),
    }),
    memory: z.object({
      totalBytes: z.coerce.string(),
      usedBytes: z.coerce.string(),
      freeBytes: z.coerce.string(),
      swapUsedBytes: z.coerce.string().optional(),
    }),
    disk: z.array(
      z.object({
        mount: z.string(),
        totalBytes: z.coerce.string(),
        usedBytes: z.coerce.string(),
        readIops: z.number().optional(),
        writeIops: z.number().optional(),
      }),
    ),
    network: z.array(
      z.object({
        interface: z.string(),
        rxBytesSec: z.number(),
        txBytesSec: z.number(),
        errors: z.number().optional(),
      }),
    ),
  }),
});

export type AgentEnrollDto = z.infer<typeof agentEnrollSchema>;
export type AgentMetricIngestDto = z.infer<typeof agentMetricIngestSchema>;
