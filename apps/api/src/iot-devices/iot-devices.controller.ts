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
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@watchtower/shared';
import {
  CreateIoTDeviceDto,
  createIoTDeviceSchema,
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
import { IoTDevicesService } from './iot-devices.service';

@ApiTags('IoT & Physical Equipment')
@ApiBearerAuth('JWT-auth')
@Controller('organizations/:organizationId/iot-devices')
@UseGuards(AuthGuard, TenantGuard, PermissionsGuard, RateLimitGuard)
export class IoTDevicesController {
  constructor(private readonly iotDevicesService: IoTDevicesService) {}

  @Post()
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @RateLimit(20, 60)
  @ApiOperation({
    summary: 'Register an IoT sensor, IP camera health probe, or UPS/HVAC physical equipment monitor (read-only)',
  })
  async createDevice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body(new ZodValidationPipe(createIoTDeviceSchema)) dto: CreateIoTDeviceDto,
    @Req() req: Request,
  ) {
    return this.iotDevicesService.createDevice({
      organizationId,
      userId: user.id,
      dto,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }

  @Get()
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiQuery({ name: 'category', required: false })
  @ApiOperation({ summary: 'List registered IoT and physical equipment devices' })
  async listDevices(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQueryDto,
    @Query('category') category?: string,
  ) {
    const { devices, meta } = await this.iotDevicesService.listDevices(
      organizationId,
      query.page,
      query.limit,
      category,
    );
    return {
      success: true,
      data: devices,
      meta,
    };
  }

  @Get(':deviceId')
  @RequirePermissions(Permissions.MONITOR_READ)
  @ApiOperation({ summary: 'Get IoT or physical equipment health status, sensor readings, and incidents' })
  async getDevice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
  ) {
    return this.iotDevicesService.getDeviceDetail(organizationId, deviceId);
  }

  @Delete(':deviceId')
  @RequirePermissions(Permissions.MONITOR_WRITE)
  @ApiOperation({ summary: 'Decommission/soft-delete an IoT or physical equipment monitor' })
  async deleteDevice(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.iotDevicesService.deleteDevice({
      organizationId,
      deviceId,
      userId: user.id,
      meta: { ipAddress: req.ip, userAgent: req.get('user-agent') },
    });
  }
}
