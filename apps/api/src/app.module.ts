import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { throttlers, UserThrottlerGuard } from './common/throttling';
import { ConfigModule } from './config/config.module';
import { ENV, parseEnv, type Env } from './config/env';
import { HealthModule } from './health/health.module';
import { AccessGuard } from './modules/access/access.guard';
import { BusinessModules } from './modules/business.modules';
import { FilesModule } from './modules/files/files';
import { PrismaModule } from './prisma/prisma.module';

/** Header and body fields that must never reach the logs. */
const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-hub-signature-256"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.idToken',
  '*.secret',
  '*.appSecret',
];

const REQUEST_ID = /^[\w-]{8,64}$/;

@Module({
  imports: [
    ConfigModule,
    FilesModule,
    LoggerModule.forRootAsync({
      useFactory: () => {
        const env: Env = parseEnv(process.env);
        return {
          pinoHttp: {
            level: env.LOG_LEVEL,
            redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
            // Correlate logs and error responses: reuse a sane incoming X-Request-Id or create one.
            genReqId: (req, res) => {
              const incoming = req.headers['x-request-id'];
              const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
              res.setHeader('X-Request-Id', id);
              return id;
            },
            autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/api/v1/health') },
            transport:
              (env.LOG_PRETTY ?? env.NODE_ENV === 'development')
                ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' } }
                : undefined,
          },
        };
      },
    }),
    ThrottlerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => throttlers(env),
    }),
    PrismaModule,
    HealthModule,
    ...BusinessModules,
  ],
  providers: [
    // Order matters: per-IP rate limiting first, then authentication and permissions, then the
    // per-user limit (it needs the verified user).
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AccessGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
  ],
})
export class AppModule {}
