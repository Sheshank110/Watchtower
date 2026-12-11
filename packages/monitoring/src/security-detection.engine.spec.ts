import {
  IncidentStatus,
  PrismaClient,
  SecurityEventCategory,
  SecurityEventStatus,
  SecuritySeverity,
} from '@watchtower/database';
import {
  DEFAULT_SECURITY_RULES,
  ingestSecurityEventAndEvaluateRules,
  sanitizeSecurityMetadata,
} from './security-detection.engine';

describe('Security Event Normalization & Detection Engine', () => {
  it('sanitizes nested passwords, secrets, tokens, and apiKey fields from metadata', () => {
    const cleaned = sanitizeSecurityMetadata({
      username: 'alice',
      password: 'plain-password',
      authToken: 'jwt-abc',
      nested: {
        apiKey: 'wt_live_secret',
        sourcePort: 443,
      },
    });

    expect(cleaned).toEqual({
      username: 'alice',
      password: '[REDACTED]',
      authToken: '[REDACTED]',
      nested: {
        apiKey: '[REDACTED]',
        sourcePort: 443,
      },
    });
  });

  it('defines all 7 required baseline detection rules', () => {
    expect(DEFAULT_SECURITY_RULES.length).toBeGreaterThanOrEqual(7);
    const keys = DEFAULT_SECURITY_RULES.map((r) => r.ruleKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        'REPEATED_AUTH_FAILURES',
        'REPEATED_AGENT_AUTH_FAILURES',
        'UNEXPECTED_AGENT_REVOCATION',
        'SECURITY_EVENT_SPIKE',
        'REPEATED_APPLICATION_FAILURES',
        'ORG_SECURITY_CHANGES',
        'SERVICE_AVAILABILITY_CHANGES',
      ]),
    );
  });

  it('deduplicates repeated events carrying identical dedupeKey within 60s window', async () => {
    const existingEvent = {
      id: 'evt-1',
      organizationId: 'org-1',
      eventType: 'AUTH_LOGIN_FAILED',
      processingStatus: SecurityEventStatus.PROCESSED,
    };

    const mockPrisma = {
      securityEvent: {
        findFirst: jest.fn().mockResolvedValue(existingEvent),
        create: jest.fn(),
      },
    } as unknown as PrismaClient;

    const result = await ingestSecurityEventAndEvaluateRules(mockPrisma, {
      organizationId: 'org-1',
      source: 'watchtower-auth',
      category: SecurityEventCategory.AUTHENTICATION,
      eventType: 'AUTH_LOGIN_FAILED',
      severity: SecuritySeverity.MEDIUM,
      description: 'Failed password check',
      dedupeKey: 'login-fail-ip-1',
    });

    expect(result.deduplicated).toBe(true);
    expect(mockPrisma.securityEvent.create).not.toHaveBeenCalled();
  });

  it('triggers a SecurityDetection and Incident when event count crosses threshold, and prevents duplicate open detections', async () => {
    const now = new Date('2026-12-12T00:00:00.000Z');
    const createdDetection = {
      id: 'det-1',
      title: 'Repeated Authentication Failures triggered',
    };
    let openDetection = null as Record<string, unknown> | null;

    const mockTx = {
      securityEvent: {
        update: jest.fn(),
      },
      securityDetection: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          if (where.status) return openDetection;
          return null;
        }),
        create: jest.fn().mockImplementation(async ({ data }) => {
          openDetection = { ...createdDetection, ...data };
          return openDetection;
        }),
        update: jest.fn(),
      },
      securityDetectionRule: {
        update: jest.fn(),
      },
      incident: {
        create: jest.fn().mockResolvedValue({ id: 'inc-sec-1' }),
      },
      incidentEvent: {
        create: jest.fn(),
      },
    };

    const mockPrisma = {
      securityEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'evt-new',
          organizationId: 'org-1',
          category: SecurityEventCategory.AUTHENTICATION,
          eventType: 'AUTH_LOGIN_FAILED',
          severity: 'HIGH',
        }),
        count: jest.fn().mockResolvedValue(5),
      },
      securityDetectionRule: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'rule-1',
            ruleKey: 'REPEATED_AUTH_FAILURES',
            name: 'Repeated Authentication Failures',
            enabled: true,
            category: SecurityEventCategory.AUTHENTICATION,
            severity: SecuritySeverity.HIGH,
            threshold: 5,
            windowSeconds: 300,
            cooldownSeconds: 900,
            conditionsJson: { eventTypes: ['AUTH_LOGIN_FAILED'] },
          },
        ]),
      },
      $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaClient;

    // First crossing creates detection + incident
    const first = await ingestSecurityEventAndEvaluateRules(mockPrisma, {
      organizationId: 'org-1',
      source: 'watchtower-auth',
      category: SecurityEventCategory.AUTHENTICATION,
      eventType: 'AUTH_LOGIN_FAILED',
      severity: SecuritySeverity.HIGH,
      description: '5th failed login',
      occurredAt: now,
    });

    expect(first.deduplicated).toBe(false);
    expect(first.triggeredDetections).toEqual(['det-1']);
    expect(mockTx.incident.create).toHaveBeenCalledTimes(1);

    // Second event while detection is OPEN updates count without creating duplicate detection/incident
    const second = await ingestSecurityEventAndEvaluateRules(mockPrisma, {
      organizationId: 'org-1',
      source: 'watchtower-auth',
      category: SecurityEventCategory.AUTHENTICATION,
      eventType: 'AUTH_LOGIN_FAILED',
      severity: SecuritySeverity.HIGH,
      description: '6th failed login',
      occurredAt: new Date(now.getTime() + 1000),
    });

    expect(second.triggeredDetections).toEqual([]);
    expect(mockTx.securityDetection.update).toHaveBeenCalledTimes(1);
    expect(mockTx.incident.create).toHaveBeenCalledTimes(1);
    expect(openDetection?.status).toBe(IncidentStatus.OPEN);
  });
});
