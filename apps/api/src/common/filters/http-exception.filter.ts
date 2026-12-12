import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import { Request, Response } from 'express';
import { ApiErrorResponse, ErrorCodes } from '@watchtower/shared';
import { ZodError } from 'zod';
import { sanitizeUrlForLogs } from '../interceptors/logging.interceptor';
import { requestMetricsRegistry } from '../observability/request-metrics.registry';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { correlationId?: string; _loggedDurationRecorded?: boolean }>();
    const correlationId = request.correlationId || crypto.randomUUID();
    if (!response.headersSent) {
      response.setHeader('X-Request-Id', correlationId);
    }

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: string = ErrorCodes.INTERNAL_SERVER_ERROR;
    let message = 'An unexpected internal server error occurred';
    let details: Array<{ field?: string; issue: string }> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        message = (body['message'] as string) || message;
        code =
          (body['code'] as string) ||
          (body['error'] as string) ||
          this.mapStatusToErrorCode(status);
        if (Array.isArray(body['message'])) {
          details = body['message'].map((msg: string) => ({ issue: msg }));
          message = 'Validation failed';
        }
      }
    } else if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      code = ErrorCodes.VALIDATION_ERROR;
      message = 'Request validation failed';
      details = exception.issues.map((issue) => ({
        field: issue.path.join('.'),
        issue: issue.message,
      }));
    } else if (exception instanceof Error) {
      this.logger.error(
        `[${correlationId}] Unhandled exception on ${request.method} ${sanitizeUrlForLogs(request.url)}: ${exception.message}`,
        exception.stack,
      );
    }

    if (!request._loggedDurationRecorded) {
      requestMetricsRegistry.record(status, 0);
    }

    const errorResponse: ApiErrorResponse = {
      success: false,
      error: {
        code,
        message,
        statusCode: status,
        details,
      },
    };

    response.status(status).json(errorResponse);
  }

  private mapStatusToErrorCode(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return ErrorCodes.BAD_REQUEST;
      case HttpStatus.UNAUTHORIZED:
        return ErrorCodes.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ErrorCodes.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ErrorCodes.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ErrorCodes.CONFLICT;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ErrorCodes.TOO_MANY_REQUESTS;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ErrorCodes.SERVICE_UNAVAILABLE;
      default:
        return ErrorCodes.INTERNAL_SERVER_ERROR;
    }
  }
}
