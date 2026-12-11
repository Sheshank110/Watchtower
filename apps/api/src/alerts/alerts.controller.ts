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
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateAlertRuleDto,
  createAlertRuleSchema,
  CreateMaintenanceWindowDto,
  createMaintenanceWindowSchema,
  UpdateAlertRuleDto,
  updateAlertRuleSchema,
} from '@watchtower/validators';
import { Request } from 'express';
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
import { AlertsService } from './alerts.service';

@ApiTags('Alert Rules & Escalations')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get('alert-rules')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List alert rules and escalation policies for organization' })
  async listRules(@Param('organizationId', ParseUUIDPipe) organizationId: string) {
    return this.alertsService.listRules(organizationId);
  }

  @Post('alert-rules')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Create a configurable alert rule with cooldown and escalation channels' })
  async createRule(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createAlertRuleSchema)) dto: CreateAlertRuleDto,
    @Req() req: Request,
  ) {
    return this.alertsService.createRule({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Patch('alert-rules/:ruleId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Update or toggle an organization alert rule' })
  async updateRule(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateAlertRuleSchema)) dto: UpdateAlertRuleDto,
    @Req() req: Request,
  ) {
    return this.alertsService.updateRule({
      organizationId,
      ruleId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Delete('alert-rules/:ruleId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Delete an alert rule' })
  async deleteRule(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.alertsService.deleteRule({
      organizationId,
      ruleId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post('alert-rules/evaluate-escalations')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Evaluate overdue unacknowledged incident escalations immediately' })
  async evaluateEscalations() {
    return this.alertsService.processPendingEscalations();
  }

  @Get('maintenance-windows')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List scheduled maintenance windows that suppress alerts' })
  async listMaintenance(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.alertsService.listMaintenanceWindows(organizationId);
  }

  @Post('maintenance-windows')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Create a maintenance window suppressing alert rules for selected monitors' })
  async createMaintenance(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createMaintenanceWindowSchema))
    dto: CreateMaintenanceWindowDto,
  ) {
    return this.alertsService.createMaintenanceWindow({
      organizationId,
      userId: user.id,
      dto,
    });
  }

  @Delete('maintenance-windows/:windowId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Remove a maintenance window' })
  async deleteMaintenance(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('windowId', ParseUUIDPipe) windowId: string,
  ) {
    return this.alertsService.deleteMaintenanceWindow(organizationId, windowId);
  }
}
