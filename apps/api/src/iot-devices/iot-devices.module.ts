import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { IoTDevicesController } from './iot-devices.controller';
import { IoTDevicesService } from './iot-devices.service';
import { IoTIngestController } from './iot-ingest.controller';

@Module({
  imports: [AuditModule],
  controllers: [IoTDevicesController, IoTIngestController],
  providers: [IoTDevicesService],
  exports: [IoTDevicesService],
})
export class IoTDevicesModule {}
