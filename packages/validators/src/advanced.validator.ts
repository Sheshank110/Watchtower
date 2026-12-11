import { z } from 'zod';
import {
  ApplicationEnvironment,
  ApplicationHealthStatus,
  EquipmentCategory,
  IntegrationCategory,
  IoTProtocol,
  JobRunStatus,
  NetworkDeviceType,
  SecurityEventCategory,
  SecuritySeverity,
  SnmpAuthProtocol,
  SnmpPrivProtocol,
  SnmpSecurityLevel,
} from '@watchtower/shared';

// ==========================================
// 1. APPLICATION & BACKGROUND JOB MONITORING
// ==========================================

export const createApplicationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  environment: z.nativeEnum(ApplicationEnvironment).default(ApplicationEnvironment.PRODUCTION),
  version: z.string().trim().max(50).optional().nullable(),
  heartbeatIntervalSeconds: z.coerce.number().int().min(10).max(86400).default(60),
  failureThreshold: z.coerce.number().int().min(1).max(20).default(3),
  metadata: z.record(z.unknown()).optional(),
});

export const applicationHeartbeatSchema = z.object({
  status: z
    .enum([
      ApplicationHealthStatus.HEALTHY,
      ApplicationHealthStatus.DEGRADED,
      ApplicationHealthStatus.DOWN,
    ])
    .default(ApplicationHealthStatus.HEALTHY),
  version: z.string().trim().max(50).optional().nullable(),
  timestamp: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const createApplicationJobSchema = z.object({
  jobKey: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[A-Za-z0-9_.:-]+$/, 'Job key contains invalid characters'),
  name: z.string().trim().min(2).max(150),
  category: z.string().trim().min(1).max(60).default('background-job'),
  expectedIntervalSeconds: z.coerce.number().int().min(10).max(604800).optional().nullable(),
  maxDurationMs: z.coerce.number().int().min(100).max(86_400_000).optional().nullable(),
  failureThreshold: z.coerce.number().int().min(1).max(20).default(2),
});

export const applicationJobEventSchema = z.object({
  jobKey: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[A-Za-z0-9_.:-]+$/),
  status: z.enum([JobRunStatus.STARTED, JobRunStatus.COMPLETED, JobRunStatus.FAILED]),
  durationMs: z.coerce.number().int().min(0).max(86_400_000).optional().nullable(),
  timestamp: z.string().datetime().optional(),
  errorMessage: z.string().max(1000).optional().nullable(),
  metadata: z.record(z.unknown()).optional(),
});

// ==========================================
// 2. NETWORK & SNMP MONITORING
// ==========================================

export const createNetworkDeviceSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    deviceType: z.nativeEnum(NetworkDeviceType).default(NetworkDeviceType.SWITCH),
    vendor: z.string().trim().max(80).optional().nullable(),
    model: z.string().trim().max(80).optional().nullable(),
    ipAddress: z
      .string()
      .trim()
      .min(3)
      .max(253)
      .refine((v) => !/[/?#@\s]/.test(v), 'Enter a valid IP or hostname'),
    snmpVersion: z.enum(['v3', 'v2c']).default('v3'),
    allowLegacySnmp: z.boolean().default(false),
    snmpPort: z.coerce.number().int().min(1).max(65535).default(161),
    snmpSecurityLevel: z
      .nativeEnum(SnmpSecurityLevel)
      .default(SnmpSecurityLevel.AUTH_PRIV),
    snmpUsername: z.string().trim().min(1).max(100).optional(),
    snmpAuthProtocol: z.nativeEnum(SnmpAuthProtocol).optional(),
    snmpAuthPassphrase: z.string().min(8).max(255).optional(),
    snmpPrivProtocol: z.nativeEnum(SnmpPrivProtocol).optional(),
    snmpPrivPassphrase: z.string().min(8).max(255).optional(),
    snmpCommunity: z.string().min(1).max(255).optional(),
    pollIntervalSeconds: z.coerce.number().int().min(30).max(86400).default(60),
    timeoutMs: z.coerce.number().int().min(1000).max(30000).default(5000),
    authorizedDeviceConfirmed: z.boolean().refine((v) => v === true, {
      message: 'Confirm explicit authorization to poll this network device',
    }),
  })
  .superRefine((data, ctx) => {
    if (data.snmpVersion === 'v2c') {
      if (!data.allowLegacySnmp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['allowLegacySnmp'],
          message: 'SNMPv2c is disabled by default; set allowLegacySnmp=true only for documented legacy equipment',
        });
      }
      if (!data.snmpCommunity) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['snmpCommunity'],
          message: 'SNMPv2c requires a community string',
        });
      }
      return;
    }

    if (!data.snmpUsername) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['snmpUsername'],
        message: 'SNMPv3 requires snmpUsername',
      });
    }
    if (
      data.snmpSecurityLevel !== SnmpSecurityLevel.NO_AUTH_NO_PRIV &&
      (!data.snmpAuthProtocol || !data.snmpAuthPassphrase)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['snmpAuthPassphrase'],
        message: 'SNMPv3 authNoPriv/authPriv requires snmpAuthProtocol and snmpAuthPassphrase (min 8 chars)',
      });
    }
    if (
      data.snmpSecurityLevel === SnmpSecurityLevel.AUTH_PRIV &&
      (!data.snmpPrivProtocol || !data.snmpPrivPassphrase)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['snmpPrivPassphrase'],
        message: 'SNMPv3 authPriv requires snmpPrivProtocol and snmpPrivPassphrase (min 8 chars)',
      });
    }
  });

// ==========================================
// 3. SECURITY EVENT INGESTION & RULES
// ==========================================

export const ingestSecurityEventSchema = z.object({
  source: z.string().trim().min(1).max(80).default('external-integration'),
  category: z.nativeEnum(SecurityEventCategory),
  eventType: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[A-Za-z0-9_.:-]+$/),
  severity: z.nativeEnum(SecuritySeverity).default(SecuritySeverity.INFO),
  description: z.string().trim().min(1).max(2000),
  sourceIp: z.string().trim().max(45).optional().nullable(),
  agentId: z.string().uuid().optional().nullable(),
  relatedUserId: z.string().uuid().optional().nullable(),
  dedupeKey: z.string().trim().max(128).optional().nullable(),
  occurredAt: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const createSecurityRuleSchema = z.object({
  ruleKey: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[A-Za-z0-9_.-]+$/),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(500),
  enabled: z.boolean().default(true),
  category: z.nativeEnum(SecurityEventCategory),
  severity: z.nativeEnum(SecuritySeverity).default(SecuritySeverity.HIGH),
  threshold: z.coerce.number().int().min(1).max(10000).default(5),
  windowSeconds: z.coerce.number().int().min(10).max(86400).default(300),
  cooldownSeconds: z.coerce.number().int().min(30).max(86400).default(900),
  conditions: z.record(z.unknown()).default({}),
});

export const updateSecurityRuleSchema = createSecurityRuleSchema
  .omit({ ruleKey: true })
  .partial();

// ==========================================
// 4. IOT & PHYSICAL EQUIPMENT MONITORING
// ==========================================

export const createIoTDeviceSchema = z.object({
  name: z.string().trim().min(2).max(100),
  deviceType: z.string().trim().min(2).max(50),
  category: z.nativeEnum(EquipmentCategory).default(EquipmentCategory.ENV_SENSOR),
  protocol: z.nativeEnum(IoTProtocol).default(IoTProtocol.HTTPS_PUSH),
  mqttTopic: z
    .string()
    .trim()
    .max(255)
    .regex(/^[A-Za-z0-9/_.-]+$/, 'Invalid MQTT topic path')
    .optional()
    .nullable(),
  endpointUrl: z.string().url().optional().nullable(),
  metadata: z.record(z.unknown()).optional(),
});

export const iotTelemetryIngestSchema = z.object({
  timestamp: z.string().datetime().optional(),
  topic: z.string().trim().max(255).optional().nullable(),
  readings: z
    .array(
      z.object({
        metric: z.string().trim().min(1).max(80),
        value: z.union([z.number(), z.boolean(), z.string().max(120)]),
        unit: z.string().trim().max(24).optional().nullable(),
      }),
    )
    .min(1)
    .max(100),
  status: z.enum(['OK', 'DEGRADED', 'ERROR']).default('OK'),
  metadata: z.record(z.unknown()).optional(),
});

// ==========================================
// 5. EXTERNAL INTEGRATIONS FRAMEWORK
// ==========================================

export const createIntegrationSchema = z.object({
  vendor: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(120),
  category: z.nativeEnum(IntegrationCategory),
  authMethod: z.enum(['NONE', 'BEARER_TOKEN', 'API_KEY', 'BASIC_AUTH', 'MQTT_TLS']).default('NONE'),
  enabled: z.boolean().default(true),
  isTestFixture: z.boolean().default(false),
  config: z.record(z.unknown()).default({}),
  credentialSecret: z.string().max(2048).optional().nullable(),
});

export type CreateApplicationDto = z.infer<typeof createApplicationSchema>;
export type ApplicationHeartbeatDto = z.infer<typeof applicationHeartbeatSchema>;
export type CreateApplicationJobDto = z.infer<typeof createApplicationJobSchema>;
export type ApplicationJobEventDto = z.infer<typeof applicationJobEventSchema>;
export type CreateNetworkDeviceDto = z.infer<typeof createNetworkDeviceSchema>;
export type IngestSecurityEventDto = z.infer<typeof ingestSecurityEventSchema>;
export type CreateSecurityRuleDto = z.infer<typeof createSecurityRuleSchema>;
export type UpdateSecurityRuleDto = z.infer<typeof updateSecurityRuleSchema>;
export type CreateIoTDeviceDto = z.infer<typeof createIoTDeviceSchema>;
export type IoTTelemetryIngestDto = z.infer<typeof iotTelemetryIngestSchema>;
export type CreateIntegrationDto = z.infer<typeof createIntegrationSchema>;
