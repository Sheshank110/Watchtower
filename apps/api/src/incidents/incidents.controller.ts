import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateIncidentNoteDto,
  createIncidentNoteSchema,
  ListPhase6IncidentsQueryDto,
  listPhase6IncidentsQuerySchema,
  UpdateIncidentDto,
  updateIncidentSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import {
  AuthenticatedPrincipal,
  CurrentUser,
} from '../common/decorators/auth-context.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantGuard } from '../memberships/tenant.guard';
import { RequirePermissions } from '../permissions/permissions.decorator';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { IncidentsService } from './incidents.service';

@ApiTags('Incidents')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/incidents')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'List monitoring incidents with filtering, search, sorting, and pagination' })
  async listIncidents(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(listPhase6IncidentsQuerySchema))
    query: ListPhase6IncidentsQueryDto,
  ) {
    const { incidents, meta } =
      await this.incidentsService.listOrganizationIncidents(organizationId, query);
    return {
      success: true,
      data: incidents,
      meta,
    };
  }

  @Get(':incidentId')
  @RequirePermissions(Permissions.INCIDENT_READ)
  @ApiOperation({ summary: 'Get incident details, event timeline, investigation notes, and telemetry' })
  async getIncident(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
  ) {
    return this.incidentsService.getIncident(organizationId, incidentId);
  }

  @Post(':incidentId/acknowledge')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.INCIDENT_MANAGE)
  @ApiOperation({ summary: 'Acknowledge an open incident without auto-resolving it' })
  async acknowledgeIncident(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.incidentsService.acknowledgeIncident({
      organizationId,
      incidentId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Patch(':incidentId')
  @RequirePermissions(Permissions.INCIDENT_MANAGE)
  @ApiOperation({ summary: 'Assign member, update status/severity, or resolve an incident with notes' })
  async updateIncident(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(updateIncidentSchema)) dto: UpdateIncidentDto,
    @Req() req: Request,
  ) {
    return this.incidentsService.updateIncident({
      organizationId,
      incidentId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Post(':incidentId/notes')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(Permissions.INCIDENT_MANAGE)
  @ApiOperation({ summary: 'Add an investigation or resolution note to an incident' })
  async addNote(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('incidentId', ParseUUIDPipe) incidentId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createIncidentNoteSchema)) dto: CreateIncidentNoteDto,
    @Req() req: Request,
  ) {
    return this.incidentsService.addNote({
      organizationId,
      incidentId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
