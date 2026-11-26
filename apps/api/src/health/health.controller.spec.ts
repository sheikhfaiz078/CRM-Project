import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TerminusModule } from '@nestjs/terminus';
import { ENV, parseEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { DatabaseHealthIndicator } from './database.health';
import { HealthController } from './health.controller';

async function createController(ping: () => Promise<void>): Promise<HealthController> {
  const moduleRef = await Test.createTestingModule({
    imports: [TerminusModule.forRoot({ logger: false })],
    controllers: [HealthController],
    providers: [
      DatabaseHealthIndicator,
      { provide: PrismaService, useValue: { ping } },
      { provide: ENV, useValue: parseEnv({ DATABASE_URL: 'postgresql://u:p@localhost/db' }) },
    ],
  }).compile();
  return moduleRef.get(HealthController);
}

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const controller = await createController(() => Promise.resolve());
    const result = await controller.readiness();
    expect(result.status).toBe('ok');
    expect(result.info).toEqual({ database: { status: 'up' } });
  });

  it('returns 503 without leaking driver details when the database is down', async () => {
    const controller = await createController(() =>
      Promise.reject(new Error('connect ECONNREFUSED db.internal.example:5432')),
    );
    await expect(controller.readiness()).rejects.toBeInstanceOf(ServiceUnavailableException);
    try {
      await controller.readiness();
    } catch (error) {
      const body = JSON.stringify((error as ServiceUnavailableException).getResponse());
      expect(body).toContain('unreachable');
      expect(body).not.toContain('db.internal.example');
    }
  });

  it('liveness does not depend on the database', async () => {
    const controller = await createController(() => Promise.reject(new Error('down')));
    expect(controller.liveness()).toMatchObject({ status: 'ok', version: '0.1.0' });
  });
});
