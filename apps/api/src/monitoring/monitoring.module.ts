import { Module } from '@nestjs/common';
import { MonitoringQueueService } from './monitoring-queue.service';

@Module({
  providers: [MonitoringQueueService],
  exports: [MonitoringQueueService],
})
export class MonitoringModule {}
