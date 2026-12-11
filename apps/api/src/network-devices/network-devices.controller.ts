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
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateNetworkDeviceDto,
  createNetworkDeviceSchema,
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
import { NetworkDevicesService } from './network-devices.service';

@ApiTags('Network Devices')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/network-devices')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class NetworkDevicesController {
  constructor(private readonly networkDevicesService: NetworkDevicesService) {}

  @Post()
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({
    summary: 'Register an authorized network device with encrypted SNMPv3 (or opt-in v2c) credentials',
  })
  async createDevice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createNetworkDeviceSchema))
    dto: CreateNetworkDeviceDto,
    @Req() req: Request,
  ) {
    return this.networkDevicesService.createDevice({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get()
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'List authorized network devices (credentials redacted)' })
  async listDevices(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { devices, meta } = await this.networkDevicesService.listDevices(
      organizationId,
      query.page,
      query.limit,
    );
    return { success: true, data: devices, meta };
  }

  @Get(':deviceId')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get network device info, interfaces, and latest SNMP poll history' })
  async getDevice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
  ) {
    return this.networkDevicesService.getDeviceDetail(organizationId, deviceId);
  }

  @Get(':deviceId/metrics')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get paginated SNMP polling metrics for a network device' })
  async getDeviceMetrics(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
  ) {
    const { metrics, meta } = await this.networkDevicesService.getDeviceMetrics(
      organizationId,
      deviceId,
      query.page,
      query.limit,
    );
    return { success: true, data: metrics, meta };
  }

  @Post(':deviceId/poll')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(15, 60)
  @ApiOperation({ summary: 'Trigger an immediate on-demand SNMP poll for this device' })
  async pollDevice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
  ) {
    return this.networkDevicesService.pollDeviceNow(organizationId, deviceId);
  }

  @Delete(':deviceId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Remove an authorized network device' })
  async deleteDevice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.networkDevicesService.deleteDevice(
      organizationId,
      deviceId,
      user.id,
      { ipAddress: req.ip, userAgent: req.get('user-agent') },
    );
  }
}
