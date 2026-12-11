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
import { Permissions } from '@watchtower/shared';
import {
  ListAgentMetricsQueryDto,
  listAgentMetricsQuerySchema,
  ListAgentsQueryDto,
  listAgentsQuerySchema,
  UpdateAgentConfigDto,
  updateAgentConfigSchema,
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
import { AgentsService } from './agents.service';

@ApiTags('Agents')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/agents')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  @Get()
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List enrolled agents in an organization' })
  async listAgents(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(listAgentsQuerySchema)) query: ListAgentsQueryDto,
  ) {
    const { agents, meta } = await this.agentsService.listAgents(organizationId, query);
    return {
      success: true,
      data: agents,
      meta,
    };
  }

  @Get(':agentId')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({
    summary: 'Get agent hardware inventory, latest telemetry, processes, services, and credentials',
  })
  async getAgent(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('agentId', ParseUUIDPipe) agentId: string,
  ) {
    return this.agentsService.getAgentDetails(organizationId, agentId);
  }

  @Get(':agentId/status')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get agent liveness, heartbeat lag, and current operational status' })
  async getAgentStatus(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('agentId', ParseUUIDPipe) agentId: string,
  ) {
    return this.agentsService.getAgentStatus(organizationId, agentId);
  }

  @Get(':agentId/metrics')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get paginated metric samples reported by an agent' })
  async listAgentMetrics(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Query(new ZodValidationPipe(listAgentMetricsQuerySchema))
    query: ListAgentMetricsQueryDto,
  ) {
    const { metrics, meta } = await this.agentsService.listAgentMetrics(
      organizationId,
      agentId,
      query,
    );
    return {
      success: true,
      data: metrics,
      meta,
    };
  }

  @Patch(':agentId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(30, 60)
  @ApiOperation({
    summary: 'Update agent heartbeat interval and monitored process/service scope',
  })
  async updateAgentConfig(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateAgentConfigSchema)) dto: UpdateAgentConfigDto,
    @Req() req: Request,
  ) {
    return this.agentsService.updateAgentConfig({
      organizationId,
      agentId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post(':agentId/rotate-credentials')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(10, 60)
  @ApiOperation({
    summary: 'Rotate agent credentials, invalidating prior active secrets (raw credential shown once)',
  })
  async rotateAgentCredentials(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.agentsService.rotateAgentCredentials({
      organizationId,
      agentId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post(':agentId/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({
    summary: 'Revoke an agent and immediately invalidate all active credentials',
  })
  async revokeAgent(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.agentsService.revokeAgent({
      organizationId,
      agentId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
