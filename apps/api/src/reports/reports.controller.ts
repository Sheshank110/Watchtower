import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions, ReportFormat } from '@watchtower/shared';
import {
  AnalyticsQueryDto,
  analyticsQuerySchema,
  CreateReportDto,
  createReportSchema,
  ExportFormatQueryDto,
  exportFormatQuerySchema,
} from '@watchtower/validators';
import { Request, Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { ReportsService } from './reports.service';

@ApiTags('Analytics & Reports')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('analytics')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Aggregate real historical monitoring uptime, latency trends, MTTA and MTTR' })
  async getAnalytics(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(analyticsQuerySchema)) query: AnalyticsQueryDto,
  ) {
    return this.reportsService.getAnalytics(organizationId, query);
  }

  @Get('reports')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List generated historical reports for an organization' })
  async listReports(@Param('organizationId', ParseUUIDPipe) organizationId: string) {
    return this.reportsService.listReports(organizationId);
  }

  @Post('reports')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Generate and persist a historical analytics report snapshot' })
  async createReport(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createReportSchema)) dto: CreateReportDto,
    @Req() req: Request,
  ) {
    return this.reportsService.createReport({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get('reports/:reportId')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get generated report details' })
  async getReport(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('reportId', ParseUUIDPipe) reportId: string,
  ) {
    return this.reportsService.getReport(organizationId, reportId);
  }

  @Get('reports/:reportId/export')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Download generated report as CSV, PDF, or JSON' })
  async exportReport(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('reportId', ParseUUIDPipe) reportId: string,
    @Query(new ZodValidationPipe(exportFormatQuerySchema))
    query: ExportFormatQueryDto,
    @Res() res: Response,
  ) {
    const exported = await this.reportsService.exportReport(
      organizationId,
      reportId,
      query.format ?? ReportFormat.CSV,
    );
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${exported.filename}"`,
    );
    res.send(exported.data);
  }
}
