import {
  IncidentSeverity,
  IncidentStatus,
  Prisma,
  PrismaClient,
  SecurityEventCategory,
  SecurityEventStatus,
  SecuritySeverity,
} from '@watchtower/database';

const SENSITIVE_META_PATTERN =
  /password|token|secret|credential|authorization|apiKey|privateKey|cookie/i;

export function sanitizeSecurityMetadata(
  metadata?: Record<string, unknown> | null,
): Record<string, unknown> | undefined {
  if (!metadata) return undefined;
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (SENSITIVE_META_PATTERN.test(k)) {
      cleaned[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      cleaned[k] = sanitizeSecurityMetadata(v as Record<string, unknown>);
    } else {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

export const DEFAULT_SECURITY_RULES: Array<{
  ruleKey: string;
  name: string;
  description: string;
  category: SecurityEventCategory;
  severity: SecuritySeverity;
  threshold: number;
  windowSeconds: number;
  cooldownSeconds: number;
  conditionsJson: Record<string, unknown>;
}> = [
  {
    ruleKey: 'REPEATED_AUTH_FAILURES',
    name: 'Repeated Authentication Failures',
    description: 'Detects bursts of failed login/authentication attempts within the evaluation window.',
    category: SecurityEventCategory.AUTHENTICATION,
    severity: SecuritySeverity.HIGH,
    threshold: 5,
    windowSeconds: 300,
    cooldownSeconds: 900,
    conditionsJson: { eventTypes: ['AUTH_LOGIN_FAILED', 'AUTH_INVALID_CREDENTIALS'] },
  },
  {
    ruleKey: 'REPEATED_AGENT_AUTH_FAILURES',
    name: 'Repeated Agent Authentication Failures',
    description: 'Detects repeated invalid or expired machine agent authentication attempts.',
    category: SecurityEventCategory.AGENT,
    severity: SecuritySeverity.HIGH,
    threshold: 5,
    windowSeconds: 300,
    cooldownSeconds: 900,
    conditionsJson: { eventTypes: ['AGENT_AUTH_FAILED', 'AGENT_CREDENTIAL_INVALID'] },
  },
  {
    ruleKey: 'UNEXPECTED_AGENT_REVOCATION',
    name: 'Unexpected Agent Revocation',
    description: 'Flags agent credential revocation events for audit review.',
    category: SecurityEventCategory.AGENT,
    severity: SecuritySeverity.MEDIUM,
    threshold: 1,
    windowSeconds: 300,
    cooldownSeconds: 600,
    conditionsJson: { eventTypes: ['AGENT_REVOKED'] },
  },
  {
    ruleKey: 'SECURITY_EVENT_SPIKE',
    name: 'Unusual Security Event Volume Spike',
    description: 'Alerts when total HIGH/CRITICAL security events exceed baseline volume.',
    category: SecurityEventCategory.INTEGRATION,
    severity: SecuritySeverity.HIGH,
    threshold: 10,
    windowSeconds: 300,
    cooldownSeconds: 900,
    conditionsJson: { severities: ['HIGH', 'CRITICAL'] },
  },
  {
    ruleKey: 'REPEATED_APPLICATION_FAILURES',
    name: 'Repeated Application Errors',
    description: 'Triggers when applications report repeated security/availability faults.',
    category: SecurityEventCategory.APPLICATION,
    severity: SecuritySeverity.MEDIUM,
    threshold: 5,
    windowSeconds: 300,
    cooldownSeconds: 900,
    conditionsJson: { eventTypes: ['APPLICATION_DOWN', 'JOB_FAILED'] },
  },
  {
    ruleKey: 'ORG_SECURITY_CHANGES',
    name: 'Organization Security Configuration Change',
    description: 'Monitors API key creation, member role changes, or detection rule changes.',
    category: SecurityEventCategory.ORGANIZATION,
    severity: SecuritySeverity.LOW,
    threshold: 1,
    windowSeconds: 60,
    cooldownSeconds: 300,
    conditionsJson: { eventTypes: ['API_KEY_CREATED', 'MEMBER_ROLE_UPDATED', 'SECURITY_RULE_UPDATED'] },
  },
  {
    ruleKey: 'SERVICE_AVAILABILITY_CHANGES',
    name: 'System Service Availability Anomaly',
    description: 'Flags repeated critical network or system service availability drops.',
    category: SecurityEventCategory.SERVICE,
    severity: SecuritySeverity.MEDIUM,
    threshold: 3,
    windowSeconds: 300,
    cooldownSeconds: 600,
    conditionsJson: { eventTypes: ['SERVICE_STOPPED', 'SNMP_DEVICE_DOWN'] },
  },
];

export async function ensureDefaultSecurityRules(
  prisma: PrismaClient,
  organizationId: string,
): Promise<void> {
  for (const rule of DEFAULT_SECURITY_RULES) {
    await prisma.securityDetectionRule.upsert({
      where: {
        organizationId_ruleKey: {
          organizationId,
          ruleKey: rule.ruleKey,
        },
      },
      create: {
        organizationId,
        ruleKey: rule.ruleKey,
        name: rule.name,
        description: rule.description,
        category: rule.category,
        severity: rule.severity,
        threshold: rule.threshold,
        windowSeconds: rule.windowSeconds,
        cooldownSeconds: rule.cooldownSeconds,
        conditionsJson: rule.conditionsJson as Prisma.InputJsonValue,
        enabled: true,
      },
      update: {},
    });
  }
}

export interface IngestSecurityEventInput {
  organizationId: string;
  source: string;
  category: SecurityEventCategory;
  eventType: string;
  severity: SecuritySeverity;
  description: string;
  sourceIp?: string | null;
  agentId?: string | null;
  relatedUserId?: string | null;
  dedupeKey?: string | null;
  occurredAt?: Date;
  metadata?: Record<string, unknown> | null;
}

function mapSecuritySeverityToIncident(sev: SecuritySeverity): IncidentSeverity {
  switch (sev) {
    case SecuritySeverity.CRITICAL:
      return IncidentSeverity.CRITICAL;
    case SecuritySeverity.HIGH:
      return IncidentSeverity.ERROR;
    case SecuritySeverity.MEDIUM:
      return IncidentSeverity.WARNING;
    default:
      return IncidentSeverity.INFO;
  }
}

function doesEventMatchRule(
  event: { category: SecurityEventCategory; eventType: string; severity: string },
  rule: { category: SecurityEventCategory; conditionsJson: unknown },
): boolean {
  const conditions = (rule.conditionsJson ?? {}) as {
    eventTypes?: string[];
    severities?: string[];
  };

  if (Array.isArray(conditions.eventTypes) && conditions.eventTypes.length > 0) {
    return conditions.eventTypes.includes(event.eventType);
  }
  if (Array.isArray(conditions.severities) && conditions.severities.length > 0) {
    return conditions.severities.includes(event.severity);
  }
  return event.category === rule.category;
}

export async function ingestSecurityEventAndEvaluateRules(
  prisma: PrismaClient,
  input: IngestSecurityEventInput,
) {
  const occurredAt = input.occurredAt ?? new Date();
  const sanitizedMeta = sanitizeSecurityMetadata(input.metadata);

  if (input.dedupeKey) {
    const recentWindow = new Date(occurredAt.getTime() - 60_000);
    const existing = await prisma.securityEvent.findFirst({
      where: {
        organizationId: input.organizationId,
        dedupeKey: input.dedupeKey,
        occurredAt: { gte: recentWindow },
      },
    });
    if (existing) {
      return { event: existing, deduplicated: true, triggeredDetections: [] };
    }
  }

  const event = await prisma.securityEvent.create({
    data: {
      organizationId: input.organizationId,
      agentId: input.agentId ?? null,
      relatedUserId: input.relatedUserId ?? null,
      source: input.source,
      category: input.category,
      eventType: input.eventType,
      severity: input.severity,
      rawMessage: input.description,
      sourceIp: input.sourceIp ?? null,
      processingStatus: SecurityEventStatus.PROCESSED,
      dedupeKey: input.dedupeKey ?? null,
      metadata: (sanitizedMeta ?? undefined) as Prisma.InputJsonValue | undefined,
      occurredAt,
    },
  });

  const enabledRules = await prisma.securityDetectionRule.findMany({
    where: {
      organizationId: input.organizationId,
      enabled: true,
    },
  });

  const triggeredDetections: string[] = [];

  for (const rule of enabledRules) {
    if (!doesEventMatchRule(event, rule)) continue;

    const windowStart = new Date(occurredAt.getTime() - rule.windowSeconds * 1000);
    const conditions = (rule.conditionsJson ?? {}) as {
      eventTypes?: string[];
      severities?: string[];
    };

    const matchCount = await prisma.securityEvent.count({
      where: {
        organizationId: input.organizationId,
        occurredAt: { gte: windowStart },
        ...(conditions.eventTypes?.length
          ? { eventType: { in: conditions.eventTypes } }
          : conditions.severities?.length
            ? { severity: { in: conditions.severities } }
            : { category: rule.category }),
      },
    });

    if (matchCount < rule.threshold) continue;

    const detectionResult = await prisma.$transaction(async (tx) => {
      const existingOpen = await tx.securityDetection.findFirst({
        where: {
          organizationId: input.organizationId,
          ruleId: rule.id,
          status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existingOpen) {
        await tx.securityDetection.update({
          where: { id: existingOpen.id },
          data: {
            eventCount: matchCount,
            lastEventAt: occurredAt,
          },
        });
        return null;
      }

      const recentCooldown = await tx.securityDetection.findFirst({
        where: {
          organizationId: input.organizationId,
          ruleId: rule.id,
          cooldownUntil: { gt: occurredAt },
        },
      });
      if (recentCooldown) return null;

      const cooldownUntil = new Date(
        occurredAt.getTime() + rule.cooldownSeconds * 1000,
      );

      const detection = await tx.securityDetection.create({
        data: {
          organizationId: input.organizationId,
          ruleId: rule.id,
          title: `${rule.name} (${matchCount} events)`,
          severity: rule.severity,
          status: IncidentStatus.OPEN,
          eventCount: matchCount,
          lastEventAt: occurredAt,
          cooldownUntil,
          metadataJson: {
            lastEventType: event.eventType,
            windowSeconds: rule.windowSeconds,
          } as Prisma.InputJsonValue,
        },
      });

      await tx.securityDetectionRule.update({
        where: { id: rule.id },
        data: { lastTriggeredAt: occurredAt },
      });

      await tx.securityEvent.update({
        where: { id: event.id },
        data: { processingStatus: SecurityEventStatus.ALERTED },
      });

      const inc = await tx.incident.create({
        data: {
          organizationId: input.organizationId,
          securityDetectionId: detection.id,
          title: `Security Alert: ${rule.name}`,
          severity: mapSecuritySeverityToIncident(rule.severity),
          status: IncidentStatus.OPEN,
          rootCauseSummary: `Rule "${rule.name}" matched ${matchCount} events within ${rule.windowSeconds}s (latest: ${event.rawMessage})`,
          startedAt: occurredAt,
          lastObservedAt: occurredAt,
        },
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: inc.id,
          eventType: 'SECURITY_DETECTION_TRIGGERED',
          message: `${rule.name}: ${matchCount} matching events observed`,
        },
      });

      return detection.id;
    });

    if (detectionResult) {
      triggeredDetections.push(detectionResult);
    }
  }

  return {
    event,
    deduplicated: false,
    triggeredDetections,
  };
}
