import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Basic service health check' })
  @ApiResponse({ status: 200, description: 'Service is reachable' })
  getHealth() {
    return this.healthService.checkLiveness();
  }

  @Get('liveness')
  @ApiOperation({ summary: 'Kubernetes/Docker liveness probe' })
  @ApiResponse({ status: 200, description: 'Process is alive' })
  getLiveness() {
    return this.healthService.checkLiveness();
  }

  @Get('readiness')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Kubernetes/Docker readiness probe inspecting DB and Redis',
  })
  @ApiResponse({
    status: 200,
    description: 'Readiness evaluation including dependencies',
  })
  async getReadiness() {
    return this.healthService.checkReadiness();
  }
}
