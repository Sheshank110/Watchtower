import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@watchtower/database';
import {
  computeOrganizationAnalytics,
  formatReportCsv,
  generateSimplePdfBuffer,
  resolveTimeRange,
} from '@watchtower/monitoring';
import {
  AnalyticsSummaryDto,
  ErrorCodes,
  ReportFormat,
} from '@watchtower/shared';
import { AnalyticsQueryDto, CreateReportDto } from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';

export interface ReportAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getAnalytics(organizationId: string, query: AnalyticsQueryDto) {
    const { rangeStart, rangeEnd } = resolveTimeRange(
      query.preset,
      query.from,
      query.to,
    );

    return computeOrganizationAnalytics(this.prisma, {
      organizationId,
      rangeStart,
      rangeEnd,
      timezone: query.timezone,
    });
  }

  async listReports(organizationId: string) {
    const rows = await this.prisma.report.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return rows.map((r) => ({
      id: r.id,
      organizationId: r.organizationId,
      title: r.title,
      reportType: r.reportType,
      timeRangePreset: r.timeRangePreset,
      rangeStart: r.rangeStart.toISOString(),
      rangeEnd: r.rangeEnd.toISOString(),
      timezone: r.timezone,
      summary: r.summaryJson as unknown as AnalyticsSummaryDto,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createReport(params: {
    organizationId: string;
    userId: string;
    dto: CreateReportDto;
    meta?: ReportAuditMeta;
  }) {
    const { rangeStart, rangeEnd } = resolveTimeRange(
      params.dto.preset,
      params.dto.from,
      params.dto.to,
    );

    const summary = await computeOrganizationAnalytics(this.prisma, {
      organizationId: params.organizationId,
      rangeStart,
      rangeEnd,
      timezone: params.dto.timezone,
    });

    const created = await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      const row = await tx.report.create({
        data: {
          organizationId: params.organizationId,
          createdByUserId: params.userId,
          title: params.dto.title,
          reportType: params.dto.reportType,
          timeRangePreset: params.dto.preset,
          rangeStart,
          rangeEnd,
          timezone: params.dto.timezone,
          summaryJson: summary as unknown as Prisma.InputJsonValue,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'REPORT_GENERATED',
          entity: 'Report',
          entityId: row.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: { title: row.title, preset: row.timeRangePreset },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return row;
    });

    return {
      id: created.id,
      organizationId: created.organizationId,
      title: created.title,
      reportType: created.reportType,
      timeRangePreset: created.timeRangePreset,
      rangeStart: created.rangeStart.toISOString(),
      rangeEnd: created.rangeEnd.toISOString(),
      timezone: created.timezone,
      summary,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async getReport(organizationId: string, reportId: string) {
    const row = await this.prisma.report.findFirst({
      where: { id: reportId, organizationId },
    });
    if (!row) {
      throw new NotFoundException({
        code: ErrorCodes.NOT_FOUND,
        message: 'Report not found.',
      });
    }

    return {
      id: row.id,
      organizationId: row.organizationId,
      title: row.title,
      reportType: row.reportType,
      timeRangePreset: row.timeRangePreset,
      rangeStart: row.rangeStart.toISOString(),
      rangeEnd: row.rangeEnd.toISOString(),
      timezone: row.timezone,
      summary: row.summaryJson as unknown as AnalyticsSummaryDto,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async exportReport(
    organizationId: string,
    reportId: string,
    format: ReportFormat,
  ): Promise<{ filename: string; contentType: string; data: Buffer | string }> {
    const report = await this.getReport(organizationId, reportId);
    const safeName = report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    if (format === ReportFormat.CSV) {
      return {
        filename: `${safeName || 'watchtower-report'}.csv`,
        contentType: 'text/csv; charset=utf-8',
        data: formatReportCsv(report.title, report.summary),
      };
    }

    if (format === ReportFormat.PDF) {
      const s = report.summary;
      const lines = [
        'WATCHTOWER INFRASTRUCTURE ANALYTICS REPORT',
        `Title: ${report.title}`,
        `Period: ${report.rangeStart} to ${report.rangeEnd} (${report.timezone})`,
        `Total Checks: ${s.totalChecks} (Passed: ${s.successfulChecks}, Failed: ${s.failedChecks})`,
        `Website Uptime Sample %: ${s.websiteUptimePercent ?? 'N/A'}`,
        `API Uptime Sample %: ${s.apiUptimePercent ?? 'N/A'}`,
        `Server Availability Sample %: ${s.serverAvailabilityPercent ?? 'N/A'}`,
        `Application Availability Sample %: ${s.applicationAvailabilityPercent ?? 'N/A'}`,
        `Incidents: ${s.incidentCount} (Resolved: ${s.resolvedIncidentCount})`,
        `MTTA: ${s.mttaSeconds !== null ? `${s.mttaSeconds}s` : 'N/A'} | MTTR: ${s.mttrSeconds !== null ? `${s.mttrSeconds}s` : 'N/A'}`,
        s.methodologyNote,
      ];
      return {
        filename: `${safeName || 'watchtower-report'}.pdf`,
        contentType: 'application/pdf',
        data: generateSimplePdfBuffer(lines),
      };
    }

    return {
      filename: `${safeName || 'watchtower-report'}.json`,
      contentType: 'application/json',
      data: JSON.stringify(report, null, 2),
    };
  }
}
