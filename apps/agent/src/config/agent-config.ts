import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  DEFAULT_AGENT_HEARTBEAT_INTERVAL_SECONDS,
  DEFAULT_AGENT_MAX_PAYLOAD_BYTES,
  DEFAULT_AGENT_METRICS_INTERVAL_SECONDS,
} from '@watchtower/shared';
import { z } from 'zod';

export const AGENT_VERSION = '0.4.0';

const SAFE_MONITORED_NAME = /^[A-Za-z0-9_.@-]+$/;

export const agentConfigSchema = z.object({
  apiBaseUrl: z
    .string()
    .url('apiBaseUrl must be a valid URL')
    .refine((raw) => {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:') return true;
      const isLocal =
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '::1';
      return (
        parsed.protocol === 'http:' &&
        (isLocal || process.env.WATCHTOWER_ALLOW_INSECURE_HTTP === 'true')
      );
    }, 'Production Watchtower agent endpoints must use https://'),
  dataDir: z.string().min(1),
  heartbeatIntervalSeconds: z.coerce
    .number()
    .int()
    .min(10)
    .max(3600)
    .default(DEFAULT_AGENT_HEARTBEAT_INTERVAL_SECONDS),
  metricsIntervalSeconds: z.coerce
    .number()
    .int()
    .min(10)
    .max(3600)
    .default(DEFAULT_AGENT_METRICS_INTERVAL_SECONDS),
  requestTimeoutMs: z.coerce.number().int().min(1000).max(60000).default(10000),
  maxPayloadBytes: z.coerce
    .number()
    .int()
    .min(4096)
    .default(DEFAULT_AGENT_MAX_PAYLOAD_BYTES),
  offlineQueueMaxItems: z.coerce.number().int().min(10).max(50000).default(2880),
  offlineQueueMaxAgeHours: z.coerce.number().int().min(1).max(168).default(24),
  offlineQueueMaxBytes: z.coerce
    .number()
    .int()
    .min(1024 * 64)
    .default(25 * 1024 * 1024),
  tlsVerify: z.boolean().default(true),
  monitoredProcesses: z
    .array(z.string().regex(SAFE_MONITORED_NAME))
    .max(50)
    .default([]),
  monitoredServices: z
    .array(z.string().regex(SAFE_MONITORED_NAME))
    .max(50)
    .default([]),
});

export type AgentConfig = z.infer<typeof agentConfigSchema>;

export function getDefaultAgentDataDir(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') {
    const programData = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir();
    return path.join(programData, 'Watchtower', 'Agent');
  }
  if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Watchtower', 'Agent');
  }
  return path.join(os.homedir(), '.watchtower-agent');
}

export function loadAgentConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
  const dataDir =
    overrides.dataDir ||
    process.env.WATCHTOWER_AGENT_DATA_DIR ||
    getDefaultAgentDataDir();
  const configFilePath = path.join(dataDir, 'agent.config.json');

  let fileConfig: Record<string, unknown> = {};
  if (fs.existsSync(configFilePath)) {
    const raw = fs.readFileSync(configFilePath, 'utf8');
    fileConfig = JSON.parse(raw) as Record<string, unknown>;
  }

  const parsedProcesses = process.env.WATCHTOWER_MONITORED_PROCESSES
    ? process.env.WATCHTOWER_MONITORED_PROCESSES.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const parsedServices = process.env.WATCHTOWER_MONITORED_SERVICES
    ? process.env.WATCHTOWER_MONITORED_SERVICES.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const merged = {
    apiBaseUrl:
      overrides.apiBaseUrl ??
      process.env.WATCHTOWER_API_URL ??
      (fileConfig['apiBaseUrl'] as string | undefined) ??
      'http://localhost:4000/api/v1',
    dataDir,
    heartbeatIntervalSeconds:
      overrides.heartbeatIntervalSeconds ??
      process.env.WATCHTOWER_HEARTBEAT_INTERVAL ??
      fileConfig['heartbeatIntervalSeconds'],
    metricsIntervalSeconds:
      overrides.metricsIntervalSeconds ??
      process.env.WATCHTOWER_METRICS_INTERVAL ??
      fileConfig['metricsIntervalSeconds'],
    requestTimeoutMs:
      overrides.requestTimeoutMs ??
      process.env.WATCHTOWER_REQUEST_TIMEOUT_MS ??
      fileConfig['requestTimeoutMs'],
    maxPayloadBytes:
      overrides.maxPayloadBytes ??
      fileConfig['maxPayloadBytes'],
    offlineQueueMaxItems:
      overrides.offlineQueueMaxItems ?? fileConfig['offlineQueueMaxItems'],
    offlineQueueMaxAgeHours:
      overrides.offlineQueueMaxAgeHours ?? fileConfig['offlineQueueMaxAgeHours'],
    offlineQueueMaxBytes:
      overrides.offlineQueueMaxBytes ?? fileConfig['offlineQueueMaxBytes'],
    tlsVerify:
      overrides.tlsVerify ??
      (process.env.WATCHTOWER_TLS_VERIFY !== undefined
        ? process.env.WATCHTOWER_TLS_VERIFY !== 'false'
        : (fileConfig['tlsVerify'] as boolean | undefined)),
    monitoredProcesses:
      overrides.monitoredProcesses ??
      parsedProcesses ??
      (fileConfig['monitoredProcesses'] as string[] | undefined),
    monitoredServices:
      overrides.monitoredServices ??
      parsedServices ??
      (fileConfig['monitoredServices'] as string[] | undefined),
  };

  return agentConfigSchema.parse(merged);
}

export function saveAgentConfig(config: AgentConfig): void {
  fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  const configFilePath = path.join(config.dataDir, 'agent.config.json');
  fs.writeFileSync(configFilePath, JSON.stringify(config, null, 2), {
    mode: 0o600,
    encoding: 'utf8',
  });
}
