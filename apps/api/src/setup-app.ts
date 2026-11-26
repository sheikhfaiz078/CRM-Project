import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import type { Env } from './config/env';

export const API_PREFIX = 'api/v1';
export const DOCS_PATH = 'api/docs';

/**
 * Applies the HTTP-level setup shared by the real server and the end-to-end tests,
 * so tests exercise exactly what runs in production.
 */
export function setupApp(app: INestApplication, env: Env): void {
  app.setGlobalPrefix(API_PREFIX);
  app.use(
    helmet({
      // Swagger UI needs inline styles/scripts; the API itself only serves JSON.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  app.enableShutdownHooks();

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('CRM Platform API')
      .setDescription(
        'REST API for the enterprise CRM, lead management, WhatsApp and GST billing platform. ' +
          'All business endpoints are under /api/v1 and require a signed-in user (from Phase 2).',
      )
      .setVersion(env.APP_VERSION)
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup(DOCS_PATH, app, document, { jsonDocumentUrl: `${DOCS_PATH}-json` });
}
