import { StandardSchemaValidationPipe, type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { AppError } from './common/errors';
import type { Env } from './config/env';

export const API_PREFIX = 'api/v1';
export const DOCS_PATH = 'api/docs';

/** Options every app instance must be created with (raw body is needed to verify webhook signatures). */
export const APP_CREATE_OPTIONS = { rawBody: true } as const;

const API_DESCRIPTION = `
REST API for the enterprise CRM, lead management, WhatsApp and GST billing platform.

**Authentication.** Sign in with Amazon Cognito (authorisation code + PKCE) and send the access token as
\`Authorization: Bearer <token>\`. Users who belong to several organisations choose one with the
\`X-Organization-Id\` header.

**Permissions.** Every endpoint states the permission it needs. Scoped permissions (own / team / org)
also limit which records are returned.

**Errors** always have the shape \`{ statusCode, error, message, details?, requestId }\`.
\`error\` is a stable machine-readable code such as \`VALIDATION_FAILED\`, \`NOT_FOUND\` or \`DUPLICATE\`.
Records of other organisations are reported as \`404 NOT_FOUND\`.

**Lists** accept \`page\` (from 1), \`pageSize\` (1-100), \`sort\` (e.g. \`-createdAt,name\`) and
filters, and return \`{ data, meta: { page, pageSize, total, totalPages } }\`.

**Money** is sent and returned as decimal strings (e.g. \`"1180.00"\`), never as floating-point numbers.
`.trim();

/**
 * Applies the HTTP-level setup shared by the real server and the end-to-end tests,
 * so tests exercise exactly what runs in production.
 */
export function setupApp(app: INestApplication, env: Env): void {
  // Read the client IP from X-Forwarded-For only when the request comes through a trusted proxy
  // (the web server or load balancer), so rate limits apply per visitor, not per web server.
  const express = app.getHttpAdapter().getInstance() as { set?: (key: string, value: unknown) => void };
  express.set?.(
    'trust proxy',
    env.TRUST_PROXY.split(',').map((value) => value.trim()),
  );
  app.setGlobalPrefix(API_PREFIX);
  // Amazon SNS posts its JSON notifications as text/plain (SES delivery events webhook).
  (app as INestApplication & { useBodyParser?: (type: string, options?: object) => unknown }).useBodyParser?.(
    'text',
    { type: 'text/plain', limit: '256kb' },
  );
  app.use(
    helmet({
      // Swagger UI needs inline styles/scripts; the API itself only serves JSON.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  app.enableShutdownHooks();
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) =>
        new AppError(
          400,
          'VALIDATION_FAILED',
          'The request is not valid',
          issues.slice(0, 50).map((issue) => ({
            path: (issue.path ?? [])
              .map((segment) => (typeof segment === 'object' ? String(segment.key) : String(segment)))
              .join('.'),
            message: issue.message,
          })),
        ),
    }),
  );

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('CRM Platform API')
      .setDescription(API_DESCRIPTION)
      .setVersion(env.APP_VERSION)
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT (Amazon Cognito access token)' })
      .build(),
  );
  SwaggerModule.setup(DOCS_PATH, app, document, {
    jsonDocumentUrl: `${DOCS_PATH}-json`,
    swaggerOptions: { persistAuthorization: true, tagsSorter: 'alpha', operationsSorter: 'alpha' },
  });
}
