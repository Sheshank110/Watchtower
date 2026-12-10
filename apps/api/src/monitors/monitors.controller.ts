import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateMonitorDto,
  createMonitorSchema,
  ListIncidentsQueryDto,
  listIncidentsQuerySchema,
  ListMonitorChecksQueryDto,
  listMonitorChecksQuerySchema,
  ListMonitorsQueryDto,
  listMonitorsQuerySchema,
  TestMonitorDto,
  testMonitorSchema,
  UpdateMonitorDto,
  updateMonitorSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimit } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { MonitorsService } from './monitors.service';

@ApiTags('Monitors')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/monitors')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class MonitorsController {
  constructor(private readonly monitorsService: MonitorsService) {}

  @Post()
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(30, 60)
  @ApiOperation({ summary: 'Create a new monitor for an organization' })
  async createMonitor(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createMonitorSchema)) dto: CreateMonitorDto,
    @Req() req: Request,
  ) {
    return this.monitorsService.createMonitor({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({ summary: 'Execute a one-off probe to validate monitor configuration' })
  async testMonitorConfiguration(
    @Body(new ZodValidationPipe(testMonitorSchema)) dto: TestMonitorDto,
  ) {
    return this.monitorsService.testMonitorConfiguration(dto);
  }

  @Get()
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List monitors belonging to an organization' })
  async listMonitors(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(listMonitorsQuerySchema)) query: ListMonitorsQueryDto,
  ) {
    const { monitors, meta } = await this.monitorsService.listMonitors(
      organizationId,
      query,
    );
    return {
      success: true,
      data: monitors,
      meta,
    };
  }

  @Get(':monitorId')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get monitor configuration and health details' })
  async getMonitor(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
  ) {
    return this.monitorsService.getMonitor(organizationId, monitorId);
  }

  @Patch(':monitorId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(40, 60)
  @ApiOperation({ summary: 'Update monitor configuration' })
  async updateMonitor(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateMonitorSchema)) dto: UpdateMonitorDto,
    @Req() req: Request,
  ) {
    return this.monitorsService.updateMonitor({
      organizationId,
      monitorId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Delete(':monitorId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Delete a monitor and unschedule future checks' })
  async deleteMonitor(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.monitorsService.deleteMonitor(organizationId, monitorId, user.id, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post(':monitorId/pause')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Pause a monitor and remove its BullMQ schedule' })
  async pauseMonitor(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.monitorsService.pauseMonitor(organizationId, monitorId, user.id, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post(':monitorId/resume')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Resume a paused monitor and restore scheduling' })
  async resumeMonitor(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.monitorsService.resumeMonitor(organizationId, monitorId, user.id, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Get(':monitorId/checks')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get paginated historical check results for a monitor' })
  async getMonitorChecks(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
    @Query(new ZodValidationPipe(listMonitorChecksQuerySchema))
    query: ListMonitorChecksQueryDto,
  ) {
    const { checks, meta } = await this.monitorsService.getMonitorChecks(
      organizationId,
      monitorId,
      query,
    );
    return {
      success: true,
      data: checks,
      meta,
    };
  }

  @Get(':monitorId/stats')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get aggregated health and latency stats for a monitor' })
  async getMonitorStats(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
  ) {
    return this.monitorsService.getMonitorStats(organizationId, monitorId);
  }

  @Get(':monitorId/incidents')
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'List incidents linked to a specific monitor' })
  async getMonitorIncidents(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('monitorId', ParseUUIDPipe) monitorId: string,
    @Query(new ZodValidationPipe(listIncidentsQuerySchema))
    query: ListIncidentsQueryDto,
  ) {
    const { incidents, meta } = await this.monitorsService.getMonitorIncidents(
      organizationId,
      monitorId,
      query,
    );
    return {
      success: true,
      data: incidents,
      meta,
    };
  }
}
