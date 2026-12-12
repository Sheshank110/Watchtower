import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_PREFIX } from '@watchtower/shared';
import cookieParser from 'cookie-parser';
import * as crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { AppConfigService } from './config/app-config.service';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    rawBody: true,
  });

  const configService = app.get(AppConfigService);

  // Express hardening & reverse-proxy trust
  app.disable('x-powered-by');
  if (configService.isProduction) {
    app.set('trust proxy', 1);
  }

  // Bounded body parsers preserving req.rawBody for cryptographic payment webhook checks
  app.useBodyParser('json', { limit: configService.maxRequestBodyBytes });
  app.useBodyParser('urlencoded', {
    limit: configService.maxRequestBodyBytes,
    extended: true,
  });

  // Correlation ID & security headers middleware (runs before Guards so 401/403/429 also carry X-Request-Id)
  app.use((req: Request & { correlationId?: string }, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-request-id'];
    const correlationId =
      typeof incoming === 'string' && /^[A-Za-z0-9_.-]{8,64}$/.test(incoming)
        ? incoming
        : crypto.randomUUID();
    req.correlationId = correlationId;
    res.setHeader('X-Request-Id', correlationId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('X-XSS-Protection', '0');
    if (configService.isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Cookie parser for HttpOnly JWT & CSRF tokens
  app.use(cookieParser());

  // Graceful SIGTERM/SIGINT shutdown hooks for containers and workers
  app.enableShutdownHooks();

  // Global API Prefix (/api/v1)
  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ''));

  // CORS Configuration
  app.enableCors({
    origin: configService.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Api-Key',
      'X-CSRF-Token',
      'X-Organization-Id',
      'X-Agent-Id',
      'X-Agent-Signature',
      'X-Agent-Timestamp',
    ],
  });

  // Global Exception Filters & Interceptors
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(
    new LoggingInterceptor(),
    new TransformInterceptor(),
  );

  // OpenAPI / Swagger Documentation (disabled by default in production unless ENABLE_SWAGGER=true)
  if (!configService.isProduction || configService.enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('WATCHTOWER API')
      .setDescription(
        'Commercial Multi-Tenant Monitoring SaaS REST API & Protocol Specifications',
      )
      .setVersion('1.0')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'JWT-auth',
      )
      .addApiKey(
        { type: 'apiKey', name: 'X-Api-Key', in: 'header' },
        'API-key-auth',
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      customSiteTitle: 'WATCHTOWER API Documentation',
    });
  }

  const port = configService.port;
  const host = configService.apiHost;

  await app.listen(port, host);
  logger.log(
    `Watchtower API Server successfully listening on http://${host}:${port}`,
  );
  if (!configService.isProduction || configService.enableSwagger) {
    logger.log(`API Documentation available at http://${host}:${port}/api/docs`);
  }
  logger.log(
    `Health liveness probe: http://${host}:${port}${API_PREFIX}/health/liveness`,
  );
  logger.log(
    `Health readiness probe: http://${host}:${port}${API_PREFIX}/health/readiness`,
  );
}

bootstrap().catch((err) => {
  console.error('Fatal bootstrap error:', err);
  process.exit(1);
});
