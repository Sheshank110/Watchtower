import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { APPLICATION_KEY_HEADER_NAME } from '@watchtower/shared';
import {
  ApplicationHeartbeatDto,
  applicationHeartbeatSchema,
  ApplicationJobEventDto,
  applicationJobEventSchema,
  CreateApplicationJobDto,
  createApplicationJobSchema,
} from '@watchtower/validators';
import { Request } from 'express';
import { RateLimit, SkipCsrf } from '../common/decorators/security.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ApplicationsService } from './applications.service';

@ApiTags('Application Ingestion')
@ApiSecurity('API-key-auth')
@SkipCsrf()
@Controller('applications/:applicationId')
@UseGuards(RateLimitGuard)
export class ApplicationsIngestController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  @RateLimit(120, 60)
  @ApiOperation({ summary: 'Report application heartbeat telemetry' })
  async submitHeartbeat(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Headers(APPLICATION_KEY_HEADER_NAME) rawKey: string | undefined,
    @Body(new ZodValidationPipe(applicationHeartbeatSchema)) dto: ApplicationHeartbeatDto,
    @Req() req: Request,
  ) {
    return this.applicationsService.recordHeartbeat({
      applicationId,
      rawKey,
      dto,
      ipAddress: req.ip,
    });
  }

  @Post('jobs')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit(60, 60)
  @ApiOperation({ summary: 'Register or update a monitored background job definition' })
  async registerJob(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Headers(APPLICATION_KEY_HEADER_NAME) rawKey: string | undefined,
    @Body(new ZodValidationPipe(createApplicationJobSchema)) dto: CreateApplicationJobDto,
  ) {
    return this.applicationsService.registerJob({
      applicationId,
      rawKey,
      dto,
    });
  }

  @Post('jobs/events')
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit(180, 60)
  @ApiOperation({ summary: 'Report background job execution events (STARTED, COMPLETED, FAILED)' })
  async reportJobEvent(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Headers(APPLICATION_KEY_HEADER_NAME) rawKey: string | undefined,
    @Body(new ZodValidationPipe(applicationJobEventSchema)) dto: ApplicationJobEventDto,
  ) {
    return this.applicationsService.recordJobEvent({
      applicationId,
      rawKey,
      dto,
    });
  }
}
