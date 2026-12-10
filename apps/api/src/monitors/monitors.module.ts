import { Module } from '@nestjs/common';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { DomainsController } from './domains.controller';
import { MonitorsController } from './monitors.controller';
import { MONITOR_DNS_LOOKUP_TOKEN, MonitorsService } from './monitors.service';

@Module({
  imports: [MonitoringModule],
  controllers: [MonitorsController, DomainsController],
  providers: [
    MonitorsService,
    {
      provide: MONITOR_DNS_LOOKUP_TOKEN,
      useValue: undefined,
    },
  ],
  exports: [MonitorsService],
})
export class MonitorsModule {}
