import { Module } from '@nestjs/common';
import { NetworkDevicesController } from './network-devices.controller';
import { NetworkDevicesService } from './network-devices.service';

@Module({
  controllers: [NetworkDevicesController],
  providers: [NetworkDevicesService],
  exports: [NetworkDevicesService],
})
export class NetworkDevicesModule {}
