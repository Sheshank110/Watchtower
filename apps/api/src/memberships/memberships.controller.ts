import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import { UpdateMemberRoleDto, updateMemberRoleSchema } from '@watchtower/validators';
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
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { MembershipsService } from './memberships.service';
import { TenantGuard } from './tenant.guard';

@ApiTags('Organization Members')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/members')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Get()
  @RequirePermissions(Permissions.MEMBER_READ)
  @ApiOperation({ summary: 'List members in an organization' })
  async listMembers(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.membershipsService.listMembers(organizationId);
  }

  @Patch(':memberId')
  @RequirePermissions(Permissions.MEMBER_UPDATE_ROLE)
  @ApiOperation({ summary: 'Update a member role within the organization' })
  async updateMemberRole(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(updateMemberRoleSchema)) dto: UpdateMemberRoleDto,
    @Req() req: Request,
  ) {
    return this.membershipsService.updateMemberRole({
      organizationId,
      memberId,
      actorUserId: user.id,
      actorRole: tenant.role,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Delete(':memberId')
  @RequirePermissions(Permissions.MEMBER_REMOVE)
  @ApiOperation({ summary: 'Remove a member from the organization' })
  async removeMember(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @CurrentTenant() tenant: TenantContext,
    @Req() req: Request,
  ) {
    return this.membershipsService.removeMember({
      organizationId,
      memberId,
      actorUserId: user.id,
      actorRole: tenant.role,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
