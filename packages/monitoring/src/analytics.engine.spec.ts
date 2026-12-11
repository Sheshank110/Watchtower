import { CheckOutcome, MonitorType, PrismaClient } from '@watchtower/database';
import {
  computeOrganizationAnalytics,
  formatReportCsv,
  generateSimplePdfBuffer,
} from './analytics.engine';

describe('Analytics Aggregation & Report Exports', () => {
  it('computes uptime percentages, MTTA, MTTR, and methodology note from real stored samples', async () => {
    const t0 = new Date('2026-12-11T10:00:00.000Z');
    const mockPrisma = {
      monitorCheckResult: {
        findMany: jest.fn().mockResolvedValue([
          {
            isUp: true,
            outcome: CheckOutcome.SUCCESS,
            responseTimeMs: 120,
            checkedAt: t0,
            monitor: { type: MonitorType.HTTPS },
          },
          {
            isUp: false,
            outcome: CheckOutcome.FAILURE,
            responseTimeMs: 400,
            checkedAt: new Date(t0.getTime() + 60_000),
            monitor: { type: MonitorType.HTTPS },
          },
          {
            isUp: true,
            outcome: CheckOutcome.SUCCESS,
            responseTimeMs: 80,
            checkedAt: t0,
            monitor: { type: MonitorType.API },
          },
        ]),
      },
      incident: {
        findMany: jest.fn().mockResolvedValue([
          {
            startedAt: t0,
            acknowledgedAt: new Date(t0.getTime() + 120_000),
            resolvedAt: new Date(t0.getTime() + 600_000),
          },
        ]),
      },
      agentHeartbeat: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ status: 'ONLINE' }, { status: 'ONLINE' }, { status: 'OFFLINE' }]),
      },
      applicationHeartbeat: {
        findMany: jest.fn().mockResolvedValue([{ status: 'HEALTHY' }]),
      },
    } as unknown as PrismaClient;

    const summary = await computeOrganizationAnalytics(mockPrisma, {
      organizationId: 'org-1',
      rangeStart: new Date(t0.getTime() - 3600_000),
      rangeEnd: new Date(t0.getTime() + 3600_000),
      timezone: 'UTC',
    });

    expect(summary.totalChecks).toBe(3);
    expect(summary.successfulChecks).toBe(2);
    expect(summary.failedChecks).toBe(1);
    expect(summary.websiteUptimePercent).toBe(50);
    expect(summary.apiUptimePercent).toBe(100);
    expect(summary.serverAvailabilityPercent).toBe(66.67);
    expect(summary.applicationAvailabilityPercent).toBe(100);
    expect(summary.mttaSeconds).toBe(120);
    expect(summary.mttrSeconds).toBe(600);
    expect(summary.methodologyNote).toContain('do not represent a contractual SLA guarantee');

    const csv = formatReportCsv('Weekly Availability', summary);
    expect(csv).toContain('Weekly Availability');
    expect(csv).toContain('Avg Latency (ms)');

    const pdf = generateSimplePdfBuffer(['WATCHTOWER TEST REPORT', 'Total Checks: 3']);
    const pdfStr = pdf.toString('utf8');
    expect(pdfStr.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfStr.trim().endsWith('%%EOF')).toBe(true);
  });
});
