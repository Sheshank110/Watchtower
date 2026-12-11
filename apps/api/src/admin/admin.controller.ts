import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PlatformRole } from '@watchtower/shared';
import {
  PaginationQueryDto,
  paginationQuerySchema,
} from '@watchtower/validators';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import {
  PlatformAdminGuard,
  RequirePlatformRoles,
} from '../common/guards/platform-admin.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AdminService } from './admin.service';

@ApiTags('Platform Administration')
@ApiBearerAuth('JWT-auth')
@Controller('admin')
@UseGuards(AuthGuard, PlatformAdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get global platform overview metrics and infrastructure health' })
  async getOverview(@CurrentUser() admin: AuthenticatedPrincipal) {
    return this.adminService.getPlatformOverview(admin.id);
  }

  @Get('organizations')
  @ApiQuery({ name: 'search', required: false })
  @ApiOperation({ summary: 'List all customer organizations with subscription and usage metadata' })
  async listOrganizations(
    @CurrentUser() admin: AuthenticatedPrincipal,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
    @Query('search') search?: string,
  ) {
    const { organizations, meta } = await this.adminService.listOrganizations(
      admin.id,
      query.page,
      query.limit,
      search,
    );
    return { success: true, data: organizations, meta };
  }

  @Get('organizations/:organizationId')
  @ApiOperation({ summary: 'Audited inspection of non-secret organization subscription & usage details' })
  async getOrganizationDetail(
    @CurrentUser() admin: AuthenticatedPrincipal,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ) {
    return this.adminService.getOrganizationDetail(admin.id, organizationId);
  }

  @Patch('organizations/:organizationId/suspension')
  @RequirePlatformRoles(PlatformRole.PLATFORM_ADMIN, PlatformRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Suspend or reactivate an organization (audited)' })
  async updateSuspension(
    @CurrentUser() admin: AuthenticatedPrincipal,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() body: { suspended: boolean; reason?: string },
  ) {
    return this.adminService.setOrganizationSuspension({
      adminUserId: admin.id,
      organizationId,
      suspended: Boolean(body?.suspended),
      reason: body?.reason,
    });
  }

  @Get('users')
  @ApiOperation({ summary: 'List registered SaaS users (sensitive credentials redacted)' })
  async listUsers(
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { users, meta } = await this.adminService.listUsers(query.page, query.limit);
    return { success: true, data: users, meta };
  }

  @Get('subscriptions')
  @ApiOperation({ summary: 'List commercial plans and customer subscriptions' })
  async listSubscriptions(
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const res = await this.adminService.listSubscriptions(query.page, query.limit);
    return {
      success: true,
      data: { plans: res.plans, subscriptions: res.subscriptions },
      meta: res.meta,
    };
  }

  @Get('payments')
  @ApiOperation({ summary: 'List platform payment gateway records' })
  async listPayments(
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { payments, meta } = await this.adminService.listPayments(query.page, query.limit);
    return { success: true, data: payments, meta };
  }

  @Get('monitoring')
  @ApiOperation({ summary: 'Get platform-wide monitor, agent, incident, and delivery summary' })
  async getMonitoringSummary() {
    return this.adminService.getPlatformMonitoringSummary();
  }

  @Get('platform-health')
  @ApiOperation({ summary: 'Check API, PostgreSQL, Redis, BullMQ queue, and integration health' })
  async getPlatformHealth(@CurrentUser() admin: AuthenticatedPrincipal) {
    return this.adminService.getPlatformHealth(admin.id);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'List platform-wide security & administrative audit events' })
  async listAuditLogs(
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { logs, meta } = await this.adminService.listGlobalAuditLogs(
      query.page,
      query.limit,
    );
    return { success: true, data: logs, meta };
  }
}
