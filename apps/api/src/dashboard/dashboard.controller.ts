import {
  Controller,
  Get,
  Headers,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ORGANIZATION_HEADER_NAME } from '@watchtower/shared';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { DashboardService } from './dashboard.service';

@ApiTags('Customer Dashboard')
@ApiBearerAuth('JWT-auth')
@Controller('dashboard')
@UseGuards(AuthGuard, RateLimitGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  @ApiQuery({ name: 'organizationId', required: false })
  @ApiOperation({ summary: 'Get aggregated real-time SaaS dashboard overview counts for active organization' })
  async getOverview(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Headers(ORGANIZATION_HEADER_NAME) headerOrgId: string | undefined,
    @Query('organizationId') queryOrgId: string | undefined,
  ) {
    return this.dashboardService.getOverview(user.id, queryOrgId || headerOrgId);
  }

  @Get('health')
  @ApiQuery({ name: 'organizationId', required: false })
  @ApiOperation({ summary: 'Get infrastructure uptime, latency trends, and subsystem health breakdown' })
  async getHealth(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Headers(ORGANIZATION_HEADER_NAME) headerOrgId: string | undefined,
    @Query('organizationId') queryOrgId: string | undefined,
  ) {
    return this.dashboardService.getHealthSummary(user.id, queryOrgId || headerOrgId);
  }

  @Get('activity')
  @ApiQuery({ name: 'organizationId', required: false })
  @ApiOperation({ summary: 'Get recent incidents, probe activity, and audit log events' })
  async getActivity(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Headers(ORGANIZATION_HEADER_NAME) headerOrgId: string | undefined,
    @Query('organizationId') queryOrgId: string | undefined,
  ) {
    return this.dashboardService.getRecentActivity(user.id, queryOrgId || headerOrgId);
  }
}
