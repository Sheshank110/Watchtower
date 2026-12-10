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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateDomainVerificationDto,
  createDomainVerificationSchema,
} from '@watchtower/validators';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { MonitorsService } from './monitors.service';

@ApiTags('Verified Domains')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/domains')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
export class DomainsController {
  constructor(private readonly monitorsService: MonitorsService) {}

  @Post()
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Create DNS TXT ownership verification challenge for a domain' })
  async createDomainChallenge(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createDomainVerificationSchema))
    dto: CreateDomainVerificationDto,
  ) {
    return this.monitorsService.createDomainVerification({
      organizationId,
      userId: user.id,
      dto,
    });
  }

  @Get()
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List domain ownership verification records for an organization' })
  async listDomains(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.monitorsService.listVerifiedDomains(organizationId);
  }

  @Post(':domainId/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Verify domain ownership by inspecting DNS TXT record' })
  async verifyDomain(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('domainId', ParseUUIDPipe) domainId: string,
  ) {
    return this.monitorsService.verifyDomainOwnership(organizationId, domainId);
  }

  @Delete(':domainId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Remove a domain verification record' })
  async deleteDomain(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('domainId', ParseUUIDPipe) domainId: string,
  ) {
    return this.monitorsService.deleteVerifiedDomain(organizationId, domainId);
  }
}
