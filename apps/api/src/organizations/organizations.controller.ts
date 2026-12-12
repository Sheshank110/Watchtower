import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCodes, Permissions } from '@watchtower/shared';
import {
  CreateOrganizationDto,
  UpdateOrganizationDto,
  createOrganizationSchema,
  updateOrganizationSchema,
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
import { OrganizationsService } from './organizations.service';

@ApiTags('Organizations')
@ApiBearerAuth('JWT-auth')
@Controller('organizations')
@UseGuards(AuthGuard, RateLimitGuard)
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new organization and assign caller as OWNER' })
  async createOrganization(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createOrganizationSchema))
    dto: CreateOrganizationDto,
    @Req() req: Request,
  ) {
    if (user.authType !== 'jwt') {
      throw new ForbiddenException({
        code: ErrorCodes.FORBIDDEN,
        message: 'Creating an organization requires a user JWT session.',
      });
    }
    return this.organizationsService.createOrganization(user.id, dto, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Get()
  @ApiOperation({ summary: 'List organizations belonging to the authenticated user' })
  async listOrganizations(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.organizationsService.listUserOrganizations(
      user.id,
      user.apiKeyOrganizationId,
    );
  }

  @Get(':organizationId')
  @UseGuards(TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.ORG_READ)
  @ApiOperation({ summary: 'Get organization details' })
  async getOrganization(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentTenant() tenant: TenantContext,
  ) {
    return this.organizationsService.getOrganizationById(
      organizationId,
      tenant.role,
    );
  }

  @Patch(':organizationId')
  @UseGuards(TenantGuard, PermissionsGuard)
  @RequirePermissions(Permissions.ORG_UPDATE)
  @ApiOperation({ summary: 'Update organization name or slug' })
  async updateOrganization(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(updateOrganizationSchema))
    dto: UpdateOrganizationDto,
    @Req() req: Request,
  ) {
    return this.organizationsService.updateOrganization({
      organizationId,
      userId: user.id,
      role: tenant.role,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
