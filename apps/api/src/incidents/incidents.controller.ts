import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import { ListIncidentsQueryDto, listIncidentsQuerySchema } from '@watchtower/validators';
import { AuthGuard } from '../auth/auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { IncidentsService } from './incidents.service';

@ApiTags('Incidents')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/incidents')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard)
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'List monitoring incidents for an organization' })
  async listIncidents(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(listIncidentsQuerySchema)) query: ListIncidentsQueryDto,
  ) {
    const { incidents, meta } = await this.incidentsService.listOrganizationIncidents(
      organizationId,
      query,
    );
    return {
      success: true,
      data: incidents,
      meta,
    };
  }

  @Get(':incidentId')
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'Get incident details and lifecycle timeline' })
  async getIncident(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
  ) {
    return this.incidentsService.getIncident(organizationId, incidentId);
  }
}
