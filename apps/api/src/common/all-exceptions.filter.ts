import {
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
  Catch,
} from '@nestjs/common';
import { Prisma } from '@crm/db';
import type { Request, Response } from 'express';
import { AppError } from './errors';

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
}

const STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE',
  429: 'TOO_MANY_REQUESTS',
};

function isHealthBody(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && 'status' in value && 'details' in value && 'info' in value
  );
}

/**
 * Centralised error handling. Every error leaves the API in one shape:
 *   { statusCode, error, message, details?, requestId }
 * Internal details (SQL, stack traces, host names) are logged, never returned.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpErrors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const body = this.toBody(exception);

    if (body.statusCode >= 500) {
      this.logger.error(
        { err: exception, method: request.method, url: request.originalUrl },
        exception instanceof Error ? exception.message : 'Unhandled error',
      );
    }
    if (response.headersSent) {
      return;
    }
    // Health checks keep Terminus' standard body ({ status, info, error, details }) for load balancers.
    if (exception instanceof HttpException && isHealthBody(exception.getResponse())) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    response.status(body.statusCode).json({ ...body, requestId: request.id });
  }

  private toBody(exception: unknown): ErrorBody {
    if (exception instanceof AppError) {
      return {
        statusCode: exception.getStatus(),
        error: exception.code,
        message: exception.message,
        details: exception.details,
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const message =
        typeof response === 'object' && response !== null && 'message' in response
          ? String((response as { message: unknown }).message)
          : exception.message;
      return { statusCode: status, error: STATUS_CODES[status] ?? 'ERROR', message };
    }
    const prisma = this.fromPrisma(exception);
    if (prisma) {
      return prisma;
    }
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'INTERNAL_ERROR',
      message: 'Something went wrong',
    };
  }

  private fromPrisma(exception: unknown): ErrorBody | undefined {
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': {
          const target = (exception.meta as { target?: unknown } | undefined)?.target;
          return {
            statusCode: 409,
            error: 'DUPLICATE',
            message: 'A record with the same unique value already exists',
            details: Array.isArray(target) ? { fields: target } : undefined,
          };
        }
        case 'P2025':
          return { statusCode: 404, error: 'NOT_FOUND', message: 'Record not found' };
        case 'P2003':
          return {
            statusCode: 422,
            error: 'INVALID_REFERENCE',
            message: 'A referenced record does not exist',
          };
        case 'P2034':
          return {
            statusCode: 409,
            error: 'TRANSACTION_CONFLICT',
            message: 'The record was changed by another request; please retry',
          };
        default:
          break;
      }
    }
    const message = exception instanceof Error ? exception.message : '';
    if (message.includes('IMMUTABLE_DOCUMENT')) {
      return { statusCode: 409, error: 'IMMUTABLE_DOCUMENT', message: 'Issued documents cannot be changed' };
    }
    if (message.includes('row-level security')) {
      // A reference to another organisation's record: report it like a missing record.
      return { statusCode: 404, error: 'NOT_FOUND', message: 'Record not found' };
    }
    return undefined;
  }
}
