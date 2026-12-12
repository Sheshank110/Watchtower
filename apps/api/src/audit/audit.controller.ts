import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import { PaginationQueryDto, paginationQuerySchema } from '@watchtower/validators';
import { AuthGuard } from '../auth/auth.guard';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { AuditService } from './audit.service';

@ApiTags('Audit Logs')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/audit-logs')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions(Permissions.AUDIT_READ)
  @ApiOperation({ summary: 'List security audit logs for an organization' })
  async listOrganizationAuditLogs(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { logs, total } = await this.auditService.findOrganizationLogs({
      organizationId,
      page: query.page,
      limit: query.limit,
    });

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      success: true,
      data: logs,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasMore: query.page < totalPages,
      },
    };
  }
}
