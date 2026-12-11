import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import {
  AgentHeartbeatDto,
  agentHeartbeatSchema,
  AgentMetricIngestDto,
  agentMetricIngestSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import {
  AuthenticatedAgentPrincipal,
  CurrentAgent,
} from '../agent-authentication/agent-auth.decorator';
import { AgentAuthGuard } from '../agent-authentication/agent-auth.guard';
import { RateLimit, SkipCsrf } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AgentMetricsService } from './agent-metrics.service';

@ApiTags('Agent Ingestion')
@ApiSecurity('API-key-auth')
@SkipCsrf()
@Controller('agents')
@UseGuards(AgentAuthGuard, RateLimitGuard)
export class AgentMetricsController {
  constructor(private readonly agentMetricsService: AgentMetricsService) {}

  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  @RateLimit(60, 60)
  @ApiOperation({
    summary: 'Submit authenticated agent liveness heartbeat and receive config updates',
  })
  async submitHeartbeat(
    @CurrentAgent() agent: AuthenticatedAgentPrincipal,
    @Body(new ZodValidationPipe(agentHeartbeatSchema)) dto: AgentHeartbeatDto,
    @Req() req: Request,
  ) {
    return this.agentMetricsService.recordHeartbeat({
      agent,
      dto,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }

  @Post('metrics')
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit(120, 60)
  @ApiOperation({
    summary: 'Ingest versioned CPU, RAM, disk, network, process, and service telemetry batch',
  })
  async submitMetrics(
    @CurrentAgent() agent: AuthenticatedAgentPrincipal,
    @Body(new ZodValidationPipe(agentMetricIngestSchema)) dto: AgentMetricIngestDto,
    @Req() req: Request,
  ) {
    const contentLengthHeader = req.headers['content-length'];
    const declaredBytes =
      typeof contentLengthHeader === 'string' ? Number(contentLengthHeader) : NaN;
    const payloadBytes = Number.isFinite(declaredBytes)
      ? declaredBytes
      : Buffer.byteLength(JSON.stringify(req.body ?? {}), 'utf8');

    return this.agentMetricsService.ingestMetrics({
      agent,
      dto,
      payloadBytes,
    });
  }

  @Post('rotate-credentials')
  @HttpCode(HttpStatus.OK)
  @RateLimit(5, 60)
  @ApiOperation({
    summary: 'Allow an active authenticated agent to rotate its own credential',
  })
  async rotateOwnCredential(
    @CurrentAgent() agent: AuthenticatedAgentPrincipal,
    @Req() req: Request,
  ) {
    return this.agentMetricsService.rotateSelfCredential({
      agent,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
  }
}
