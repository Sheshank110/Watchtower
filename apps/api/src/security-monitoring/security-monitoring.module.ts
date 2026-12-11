import { Module } from '@nestjs/common';
import { SecurityMonitoringController } from './security-monitoring.controller';
import { SecurityMonitoringService } from './security-monitoring.service';

@Module({
  controllers: [SecurityMonitoringController],
  providers: [SecurityMonitoringService],
  exports: [SecurityMonitoringService],
})
export class SecurityMonitoringModule {}
