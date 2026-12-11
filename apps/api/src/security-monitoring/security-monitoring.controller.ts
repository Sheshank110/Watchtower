import {
  Body,
  Controller,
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
import { Permissions, SecurityEventCategory } from '@watchtower/shared';
import {
  CreateSecurityRuleDto,
  createSecurityRuleSchema,
  IngestSecurityEventDto,
  ingestSecurityEventSchema,
  PaginationQueryDto,
  paginationQuerySchema,
  UpdateSecurityRuleDto,
  updateSecurityRuleSchema,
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
import { SecurityMonitoringService } from './security-monitoring.service';

@ApiTags('Security Monitoring')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class SecurityMonitoringController {
  constructor(private readonly securityService: SecurityMonitoringService) {}

  @Post('security-events')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(120, 60)
  @ApiOperation({
    summary: 'Ingest and normalize a security event and evaluate configurable detection rules',
  })
  async ingestEvent(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body(new ZodValidationPipe(ingestSecurityEventSchema))
    dto: IngestSecurityEventDto,
    @Req() req: Request,
  ) {
    return this.securityService.ingestEvent({
      organizationId,
      dto,
      fallbackSourceIp: req.ip,
    });
  }

  @Get('security-events')
  @RequirePermissions(Permissions.AUDIT_READ)
  @ApiOperation({ summary: 'List normalized security events for an organization' })
  async listEvents(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
    @Query('category') category?: SecurityEventCategory,
  ) {
    const { events, meta } = await this.securityService.listEvents(
      organizationId,
      query.page,
      query.limit,
      category,
    );
    return { success: true, data: events, meta };
  }

  @Get('security-rules')
  @RequirePermissions(Permissions.AUDIT_READ)
  @ApiOperation({ summary: 'List security detection rules for an organization' })
  async listRules(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.securityService.listRules(organizationId);
  }

  @Post('security-rules')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Create a custom security detection rule' })
  async createRule(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createSecurityRuleSchema))
    dto: CreateSecurityRuleDto,
    @Req() req: Request,
  ) {
    return this.securityService.createRule({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Patch('security-rules/:ruleId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Enable/disable or tune a security detection rule' })
  async updateRule(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateSecurityRuleSchema))
    dto: UpdateSecurityRuleDto,
    @Req() req: Request,
  ) {
    return this.securityService.updateRule({
      organizationId,
      ruleId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get('security-detections')
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'List triggered security detections for an organization' })
  async listDetections(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.securityService.listDetections(organizationId);
  }
}
