import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AppConfigService } from '../config/app-config.service';

describe('HealthController', () => {
  let controller: HealthController;

  const mockPrismaService = {
    ping: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 2 }),
  };

  const mockRedisService = {
    ping: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 1 }),
  };

  const mockConfigService = {
    nodeEnv: 'test',
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: RedisService, useValue: mockRedisService },
        { provide: AppConfigService, useValue: mockConfigService },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return liveness status', () => {
    const liveness = controller.getLiveness();
    expect(liveness.status).toBe('ok');
    expect(liveness).toHaveProperty('uptime');
    expect(liveness).toHaveProperty('timestamp');
  });

  it('should return readiness status with services evaluated', async () => {
    const readiness = await controller.getReadiness();
    expect(readiness.status).toBe('ok');
    expect(readiness.services.database.status).toBe('up');
    expect(readiness.services.redis.status).toBe('up');
  });
});
