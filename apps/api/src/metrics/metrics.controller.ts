import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCodes } from '@watchtower/shared';
import { Response } from 'express';
import { constantTimeEquals } from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { MetricsService } from './metrics.service';

@ApiTags('Observability & Metrics')
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metricsService: MetricsService,
    private readonly config: AppConfigService,
  ) {}

  private authorizeScraper(authHeader?: string, tokenHeader?: string): void {
    const expected = this.config.metricsAuthToken;
    if (!expected) {
      if (this.config.isProduction) {
        throw new ForbiddenException({
          code: ErrorCodes.FORBIDDEN,
          message: 'METRICS_AUTH_TOKEN must be configured to access /metrics in production.',
        });
      }
      return;
    }

    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const supplied = (tokenHeader || bearer || '').trim();
    if (!supplied || !constantTimeEquals(supplied, expected)) {
      throw new UnauthorizedException({
        code: ErrorCodes.UNAUTHORIZED,
        message: 'Invalid or missing metrics scraper token.',
      });
    }
  }

  @Get()
  @ApiOperation({ summary: 'JSON observability metrics snapshot (API, DB, Redis, Queue, Agents)' })
  async getMetricsJson(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('x-metrics-token') tokenHeader: string | undefined,
  ) {
    this.authorizeScraper(authHeader, tokenHeader);
    return this.metricsService.getOperationalMetrics();
  }

  @Get('prometheus')
  @ApiOperation({ summary: 'Prometheus text format metrics exposition' })
  async getPrometheusMetrics(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('x-metrics-token') tokenHeader: string | undefined,
    @Res() res: Response,
  ) {
    this.authorizeScraper(authHeader, tokenHeader);
    const body = await this.metricsService.renderPrometheusText();
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.status(200).send(body);
  }
}
