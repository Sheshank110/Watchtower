import { Injectable } from '@nestjs/common';
import { EnvConfig, validateEnv } from '@watchtower/validators';

@Injectable()
export class AppConfigService {
  private readonly config: EnvConfig;

  constructor() {
    this.config = validateEnv(process.env);
  }

  get nodeEnv(): string {
    return this.config.NODE_ENV;
  }

  get isProduction(): boolean {
    return this.config.NODE_ENV === 'production';
  }

  get port(): number {
    return this.config.PORT;
  }

  get apiHost(): string {
    return this.config.API_HOST;
  }

  get corsOrigins(): string[] {
    return this.config.CORS_ORIGINS.split(',').map((origin) => origin.trim());
  }

  get databaseUrl(): string {
    return this.config.DATABASE_URL;
  }

  get redisUrl(): string {
    return this.config.REDIS_URL;
  }

  get jwtSecret(): string {
    return this.config.JWT_SECRET;
  }

  get jwtExpiresIn(): string {
    return this.config.JWT_EXPIRES_IN;
  }

  get encryptionKey(): string {
    return this.config.ENCRYPTION_KEY;
  }
}
