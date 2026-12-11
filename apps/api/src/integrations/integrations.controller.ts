import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateIntegrationDto,
  createIntegrationSchema,
  PaginationQueryDto,
  paginationQuerySchema,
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
import { IntegrationsService } from './integrations.service';

@ApiTags('External Integrations')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/integrations')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Post()
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({ summary: 'Register a third-party vendor integration with encrypted credentials' })
  async createIntegration(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createIntegrationSchema)) dto: CreateIntegrationDto,
    @Req() req: Request,
  ) {
    return this.integrationsService.createIntegration({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get()
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List configured external integrations for an organization' })
  async listIntegrations(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { integrations, meta } = await this.integrationsService.listIntegrations(
      organizationId,
      query.page,
      query.limit,
    );
    return {
      success: true,
      data: integrations,
      meta,
    };
  }

  @Get(':integrationId')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get external integration health, execution history, and incidents' })
  async getIntegration(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('integrationId', ParseUUIDPipe) integrationId: string,
  ) {
    return this.integrationsService.getIntegrationDetail(organizationId, integrationId);
  }

  @Post(':integrationId/test')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({ summary: 'Test connectivity and health for a configured external integration' })
  async testIntegration(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('integrationId', ParseUUIDPipe) integrationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.integrationsService.runIntegrationAction({
      organizationId,
      integrationId,
      userId: user.id,
      action: 'test',
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post(':integrationId/sync')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({ summary: 'Run an on-demand synchronization check for an enabled integration' })
  async syncIntegration(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('integrationId', ParseUUIDPipe) integrationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.integrationsService.runIntegrationAction({
      organizationId,
      integrationId,
      userId: user.id,
      action: 'sync',
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Delete(':integrationId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Revoke credentials and soft-delete an external integration' })
  async revokeIntegration(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('integrationId', ParseUUIDPipe) integrationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.integrationsService.deleteIntegration({
      organizationId,
      integrationId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
