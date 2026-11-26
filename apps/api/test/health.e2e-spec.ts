import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { ENV, type Env } from '../src/config/env';
import { setupApp } from '../src/setup-app';

async function startApp(): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({ logger: false });
  setupApp(app, app.get<Env>(ENV));
  await app.init();
  return app;
}

describe('API end-to-end (real PostgreSQL)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await startApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health reports the database as up', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.info.database.status).toBe('up');
  });

  it('GET /api/v1/health/live answers without dependencies', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
    expect(response.body.status).toBe('ok');
  });

  it('serves the OpenAPI document with the health endpoints', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(response.body.info.title).toBe('CRM Platform API');
    expect(Object.keys(response.body.paths)).toEqual(
      expect.arrayContaining(['/api/v1/health', '/api/v1/health/live']),
    );
  });

  it('sends security headers and hides the framework', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 404 for unknown routes', async () => {
    await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);
  });
});

describe('API end-to-end (database unavailable)', () => {
  const originalUrl = process.env.DATABASE_URL;
  let app: INestApplication<App>;

  beforeAll(async () => {
    process.env.DATABASE_URL = 'postgresql://nobody:nothing@127.0.0.1:1/none';
    app = await startApp();
  });

  afterAll(async () => {
    await app.close();
    process.env.DATABASE_URL = originalUrl;
  });

  it('GET /api/v1/health returns 503 when PostgreSQL is unreachable', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(503);
    expect(response.body.status).toBe('error');
    expect(JSON.stringify(response.body)).not.toContain('127.0.0.1');
  });
});
