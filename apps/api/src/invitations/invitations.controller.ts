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
  CreateInvitationDto,
  InvitationTokenDto,
  createInvitationSchema,
  invitationTokenSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentTenant,
  CurrentUser,
  TenantContext,
} from '../common/decorators/auth-context.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { InvitationsService } from './invitations.service';

@ApiTags('Team Invitations')
@ApiBearerAuth('JWT-auth')
@Controller()
@UseGuards(AuthGuard, RateLimitGuard)
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post('organizations/:organizationId/invitations')
  @UseGuards(TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.INVITATION_CREATE)
  @ApiOperation({ summary: 'Create and email a team invitation' })
  async createInvitation(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(createInvitationSchema)) dto: CreateInvitationDto,
    @Req() req: Request,
  ) {
    return this.invitationsService.createInvitation({
      organizationId,
      inviterUserId: user.id,
      inviterRole: tenant.role,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get('organizations/:organizationId/invitations')
  @UseGuards(TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.INVITATION_READ)
  @ApiOperation({ summary: 'List organization invitations' })
  async listInvitations(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.invitationsService.listOrganizationInvitations(organizationId);
  }

  @Delete('organizations/:organizationId/invitations/:invitationId')
  @UseGuards(TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.INVITATION_REVOKE)
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  async revokeInvitation(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.invitationsService.revokeInvitation({
      organizationId,
      invitationId,
      actorUserId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post('invitations/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a team invitation using one-time token' })
  async acceptInvitation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(invitationTokenSchema)) dto: InvitationTokenDto,
    @Req() req: Request,
  ) {
    return this.invitationsService.acceptInvitation({
      rawToken: dto.token,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post('invitations/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject a team invitation using one-time token' })
  async rejectInvitation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(invitationTokenSchema)) dto: InvitationTokenDto,
    @Req() req: Request,
  ) {
    return this.invitationsService.rejectInvitation({
      rawToken: dto.token,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
