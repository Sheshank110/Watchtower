import { Module } from '@nestjs/common';
import { ApplicationsIngestController } from './applications-ingest.controller';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';

@Module({
  controllers: [ApplicationsController, ApplicationsIngestController],
  providers: [ApplicationsService],
  exports: [ApplicationsService],
})
export class ApplicationsModule {}
