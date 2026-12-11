import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { AgentMetricsController } from './agent-metrics.controller';
import { AgentMetricsService } from './agent-metrics.service';
import { AgentTelemetryQueueService } from './agent-telemetry-queue.service';

@Module({
  imports: [AgentsModule],
  controllers: [AgentMetricsController],
  providers: [AgentMetricsService, AgentTelemetryQueueService],
  exports: [AgentMetricsService, AgentTelemetryQueueService],
})
export class AgentMetricsModule {}
