import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_PREFIX } from '@watchtower/shared';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { AppConfigService } from './config/app-config.service';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { rawBody: true });

  const configService = app.get(AppConfigService);

  // Cookie parser for HttpOnly JWT & CSRF tokens
  app.use(cookieParser());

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

  // OpenAPI / Swagger Documentation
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

  const port = configService.port;
  const host = configService.apiHost;

  await app.listen(port, host);
  logger.log(
    `Watchtower API Server successfully listening on http://${host}:${port}`,
  );
  logger.log(`API Documentation available at http://${host}:${port}/api/docs`);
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
