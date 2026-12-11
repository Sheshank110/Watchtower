import {
  ApplicationHealthStatus,
  CheckOutcome,
  MonitorType,
  PrismaClient,
} from '@watchtower/database';
import { AnalyticsSummaryDto } from '@watchtower/shared';

function computeSampleRatio(successCount: number, totalCount: number): number | null {
  if (totalCount === 0) return null;
  return Number(((successCount / totalCount) * 100).toFixed(2));
}

export function resolveTimeRange(
  preset: '24h' | '7d' | '30d' | '90d' | 'custom',
  fromIso?: string,
  toIso?: string,
): { rangeStart: Date; rangeEnd: Date } {
  const now = new Date();
  if (preset === 'custom' && fromIso && toIso) {
    const start = new Date(fromIso);
    const end = new Date(toIso);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && start < end) {
      return { rangeStart: start, rangeEnd: end };
    }
  }

  const hoursMap: Record<string, number> = {
    '24h': 24,
    '7d': 24 * 7,
    '30d': 24 * 30,
    '90d': 24 * 90,
  };
  const hours = hoursMap[preset] ?? 24 * 7;
  return {
    rangeStart: new Date(now.getTime() - hours * 3600 * 1000),
    rangeEnd: now,
  };
}

export async function computeOrganizationAnalytics(
  prisma: PrismaClient,
  params: {
    organizationId: string;
    rangeStart: Date;
    rangeEnd: Date;
    timezone: string;
  },
): Promise<AnalyticsSummaryDto> {
  const { organizationId, rangeStart, rangeEnd, timezone } = params;

  const [checks, incidents, heartbeats, appHeartbeats] = await Promise.all([
    prisma.monitorCheckResult.findMany({
      where: {
        organizationId,
        checkedAt: { gte: rangeStart, lte: rangeEnd },
      },
      select: {
        isUp: true,
        outcome: true,
        responseTimeMs: true,
        checkedAt: true,
        monitor: { select: { type: true } },
      },
      orderBy: { checkedAt: 'asc' },
      take: 5000,
    }),
    prisma.incident.findMany({
      where: {
        organizationId,
        startedAt: { gte: rangeStart, lte: rangeEnd },
      },
      select: {
        startedAt: true,
        acknowledgedAt: true,
        resolvedAt: true,
      },
    }),
    prisma.agentHeartbeat.findMany({
      where: {
        organizationId,
        reportedAt: { gte: rangeStart, lte: rangeEnd },
      },
      select: { status: true },
      take: 5000,
    }),
    prisma.applicationHeartbeat.findMany({
      where: {
        organizationId,
        reportedAt: { gte: rangeStart, lte: rangeEnd },
      },
      select: { status: true },
      take: 5000,
    }),
  ]);

  let totalChecks = 0;
  let successfulChecks = 0;
  let webTotal = 0;
  let webOk = 0;
  let apiTotal = 0;
  let apiOk = 0;

  const bucketMap = new Map<
    string,
    { sumLatency: number; count: number; successCount: number }
  >();

  for (const c of checks) {
    totalChecks += 1;
    const isOk = c.isUp || c.outcome === CheckOutcome.SUCCESS;
    if (isOk) successfulChecks += 1;

    const mType = c.monitor.type;
    if (mType === MonitorType.HTTP || mType === MonitorType.HTTPS) {
      webTotal += 1;
      if (isOk) webOk += 1;
    } else if (mType === MonitorType.API) {
      apiTotal += 1;
      if (isOk) apiOk += 1;
    }

    const bucketKey = c.checkedAt.toISOString().slice(0, 13) + ':00Z';
    const existing = bucketMap.get(bucketKey) ?? {
      sumLatency: 0,
      count: 0,
      successCount: 0,
    };
    existing.sumLatency += c.responseTimeMs;
    existing.count += 1;
    if (isOk) existing.successCount += 1;
    bucketMap.set(bucketKey, existing);
  }

  let serverOk = 0;
  for (const hb of heartbeats) {
    if (hb.status === 'ONLINE') serverOk += 1;
  }

  let appOk = 0;
  for (const ahb of appHeartbeats) {
    if (ahb.status === ApplicationHealthStatus.HEALTHY) appOk += 1;
  }

  let ackSumSec = 0;
  let ackCount = 0;
  let resolveSumSec = 0;
  let resolveCount = 0;

  for (const inc of incidents) {
    if (inc.acknowledgedAt) {
      ackSumSec += Math.max(
        0,
        Math.round((inc.acknowledgedAt.getTime() - inc.startedAt.getTime()) / 1000),
      );
      ackCount += 1;
    }
    if (inc.resolvedAt) {
      resolveSumSec += Math.max(
        0,
        Math.round((inc.resolvedAt.getTime() - inc.startedAt.getTime()) / 1000),
      );
      resolveCount += 1;
    }
  }

  const latencyTrend = Array.from(bucketMap.entries()).map(([bucket, stats]) => ({
    bucket,
    avgLatencyMs: Math.round(stats.sumLatency / stats.count),
    successRatePercent: Number(((stats.successCount / stats.count) * 100).toFixed(2)),
  }));

  return {
    rangeStart: rangeStart.toISOString(),
    rangeEnd: rangeEnd.toISOString(),
    timezone,
    methodologyNote:
      'Observed sample ratios reflect recorded probe/heartbeat outcomes during the selected period and do not represent a contractual SLA guarantee.',
    websiteUptimePercent: computeSampleRatio(webOk, webTotal),
    apiUptimePercent: computeSampleRatio(apiOk, apiTotal),
    serverAvailabilityPercent: computeSampleRatio(serverOk, heartbeats.length),
    applicationAvailabilityPercent: computeSampleRatio(appOk, appHeartbeats.length),
    totalChecks,
    successfulChecks,
    failedChecks: totalChecks - successfulChecks,
    incidentCount: incidents.length,
    resolvedIncidentCount: resolveCount,
    mttaSeconds: ackCount > 0 ? Math.round(ackSumSec / ackCount) : null,
    mttrSeconds: resolveCount > 0 ? Math.round(resolveSumSec / resolveCount) : null,
    latencyTrend,
  };
}

function escapeCsvField(val: string): string {
  if (/[",\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function formatReportCsv(title: string, summary: AnalyticsSummaryDto): string {
  const lines: string[] = [
    'Report Title,Range Start,Range End,Timezone,Total Checks,Successful Checks,Failed Checks,Website Sample %,API Sample %,Server Sample %,App Sample %,Incidents,MTTA (s),MTTR (s)',
    [
      title,
      summary.rangeStart,
      summary.rangeEnd,
      summary.timezone,
      String(summary.totalChecks),
      String(summary.successfulChecks),
      String(summary.failedChecks),
      summary.websiteUptimePercent !== null ? String(summary.websiteUptimePercent) : 'N/A',
      summary.apiUptimePercent !== null ? String(summary.apiUptimePercent) : 'N/A',
      summary.serverAvailabilityPercent !== null ? String(summary.serverAvailabilityPercent) : 'N/A',
      summary.applicationAvailabilityPercent !== null ? String(summary.applicationAvailabilityPercent) : 'N/A',
      String(summary.incidentCount),
      summary.mttaSeconds !== null ? String(summary.mttaSeconds) : 'N/A',
      summary.mttrSeconds !== null ? String(summary.mttrSeconds) : 'N/A',
    ]
      .map(escapeCsvField)
      .join(','),
    '',
    'Bucket (UTC Hour),Avg Latency (ms),Success Rate (%)',
    ...summary.latencyTrend.map((row) =>
      [row.bucket, String(row.avgLatencyMs), String(row.successRatePercent)]
        .map(escapeCsvField)
        .join(','),
    ),
  ];

  return lines.join('\r\n');
}

export function generateSimplePdfBuffer(lines: string[]): Buffer {
  const sanitizePdfText = (input: string) =>
    input
      .replace(/[^\x20-\x7e]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const textOps = lines
    .slice(0, 42)
    .map((line, idx) => {
      const y = 760 - idx * 16;
      return `BT /F1 10 Tf 48 ${y} Td (${sanitizePdfText(line)}) Tj ET`;
    })
    .join('\n');

  const streamContent = textOps + '\n';
  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}endstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
