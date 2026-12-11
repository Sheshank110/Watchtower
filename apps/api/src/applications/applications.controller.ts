import {
  Body,
  Controller,
  Delete,
  Get,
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
  CreateApplicationDto,
  createApplicationSchema,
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
import { ApplicationsService } from './applications.service';

@ApiTags('Applications')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/applications')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post()
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({ summary: 'Register an application for heartbeat and background job monitoring' })
  async createApplication(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createApplicationSchema)) dto: CreateApplicationDto,
    @Req() req: Request,
  ) {
    return this.applicationsService.createApplication({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get()
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List registered applications in an organization' })
  async listApplications(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { applications, meta } = await this.applicationsService.listApplications(
      organizationId,
      query.page,
      query.limit,
    );
    return {
      success: true,
      data: applications,
      meta,
    };
  }

  @Get(':applicationId')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get application health, recent heartbeats, jobs, and incident history' })
  async getApplication(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
  ) {
    return this.applicationsService.getApplicationDetail(organizationId, applicationId);
  }

  @Delete(':applicationId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Soft-delete a registered application' })
  async deleteApplication(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.applicationsService.deleteApplication({
      organizationId,
      applicationId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
