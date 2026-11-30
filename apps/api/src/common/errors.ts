import { HttpException } from '@nestjs/common';

export interface ErrorDetail {
  path?: string;
  message: string;
  [key: string]: unknown;
}

/**
 * The single error type thrown by services. The global filter turns it into the standard
 * response body: { statusCode, error, message, details?, requestId }.
 */
export class AppError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[] | Record<string, unknown>,
  ) {
    super({ statusCode: status, error: code, message, details }, status);
  }
}

export const badRequest = (code: string, message: string, details?: AppError['details']) =>
  new AppError(400, code, message, details);
export const unauthorized = (message = 'Sign-in required', code = 'UNAUTHENTICATED') =>
  new AppError(401, code, message);
export const forbidden = (message = 'You do not have permission to do this', code = 'FORBIDDEN') =>
  new AppError(403, code, message);
/** 404 is also used for records of other organisations, so their existence is never revealed. */
export const notFound = (entity: string) => new AppError(404, 'NOT_FOUND', `${entity} not found`);
export const conflict = (code: string, message: string, details?: AppError['details']) =>
  new AppError(409, code, message, details);
/** A valid request that breaks a business rule (e.g. issuing an invoice without a GSTIN). */
export const unprocessable = (code: string, message: string, details?: AppError['details']) =>
  new AppError(422, code, message, details);
/** 503 for a missing integration. `details.service` lets clients react, e.g. `sign_in` sends people to the sign-in page. */
export const notConfigured = (service: string, details?: { service: string }) =>
  new AppError(503, 'SERVICE_NOT_CONFIGURED', `${service} is not configured for this environment`, details);
export const upstreamFailed = (service: string, message: string) =>
  new AppError(502, 'UPSTREAM_ERROR', `${service}: ${message}`);
