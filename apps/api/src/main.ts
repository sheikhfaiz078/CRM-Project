import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { ENV, type Env } from './config/env';
import { APP_CREATE_OPTIONS, DOCS_PATH, setupApp } from './setup-app';

async function bootstrap(): Promise<void> {
  // Local development reads apps/api/.env; containers get real environment variables instead.
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const app = await NestFactory.create(AppModule, { ...APP_CREATE_OPTIONS, bufferLogs: true });
  app.useLogger(app.get(Logger));

  const env = app.get<Env>(ENV);
  setupApp(app, env);

  await app.listen(env.PORT);
  app.get(Logger).log(`API listening on port ${env.PORT}; docs at /${DOCS_PATH}`);
}

void bootstrap();
