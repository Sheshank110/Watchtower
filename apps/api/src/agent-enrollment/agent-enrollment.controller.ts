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
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  AgentEnrollDto,
  agentEnrollSchema,
  CreateAgentEnrollmentTokenDto,
  createAgentEnrollmentTokenSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimit, SkipCsrf } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { AgentEnrollmentService } from './agent-enrollment.service';

@ApiTags('Agent Enrollment')
@Controller()
@UseGuards(RateLimitGuard)
export class AgentEnrollmentController {
  constructor(private readonly enrollmentService: AgentEnrollmentService) {}

  @Post('organizations/:organizationId/agents/enrollment-tokens')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({
    summary: 'Generate a single-use or bounded-use agent enrollment token (raw token shown once)',
  })
  async createEnrollmentToken(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createAgentEnrollmentTokenSchema))
    dto: CreateAgentEnrollmentTokenDto,
    @Req() req: Request,
  ) {
    return this.enrollmentService.createEnrollmentToken({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get('organizations/:organizationId/agents/enrollment-tokens')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List agent enrollment tokens (hashes omitted)' })
  async listEnrollmentTokens(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.enrollmentService.listEnrollmentTokens(organizationId);
  }

  @Delete('organizations/:organizationId/agents/enrollment-tokens/:tokenId')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Revoke an unused or active agent enrollment token' })
  async revokeEnrollmentToken(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('tokenId', ParseUUIDPipe) tokenId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.enrollmentService.revokeEnrollmentToken({
      organizationId,
      tokenId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post('agents/enroll')
  @SkipCsrf()
  @HttpCode(HttpStatus.CREATED)
  @RateLimit(20, 60)
  @ApiOperation({
    summary: 'Enroll a local monitoring agent using an organization enrollment token',
  })
  async enrollAgent(
    @Body(new ZodValidationPipe(agentEnrollSchema)) dto: AgentEnrollDto,
    @Req() req: Request,
  ) {
    return this.enrollmentService.enrollAgent({
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
