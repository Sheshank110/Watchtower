import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { IOT_DEVICE_KEY_HEADER_NAME } from '@watchtower/shared';
import {
  IoTTelemetryIngestDto,
  iotTelemetryIngestSchema,
} from '@watchtower/validators';
import { RateLimit, SkipCsrf } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { IoTDevicesService } from './iot-devices.service';

@ApiTags('IoT Telemetry Ingestion')
@ApiSecurity('API-key-auth')
@SkipCsrf()
@Controller('iot-devices/:deviceId')
@UseGuards(RateLimitGuard)
export class IoTIngestController {
  constructor(private readonly iotDevicesService: IoTDevicesService) {}

  @Post('telemetry')
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit(120, 60)
  @ApiOperation({
    summary: 'Ingest read-only IoT/physical equipment telemetry readings using X-Device-Key auth',
  })
  async ingestTelemetry(
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
    @Headers(IOT_DEVICE_KEY_HEADER_NAME) rawKey: string | undefined,
    @Body(new ZodValidationPipe(iotTelemetryIngestSchema)) dto: IoTTelemetryIngestDto,
  ) {
    return this.iotDevicesService.ingestTelemetry({
      deviceId,
      rawKey,
      dto,
    });
  }
}
