import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service';

/** Reports whether PostgreSQL answers a trivial query within the timeout. */
@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly prisma: PrismaService,
    private readonly health: HealthIndicatorService,
  ) {}

  async isHealthy(key = 'database', timeoutMs = 3000) {
    const indicator = this.health.check(key);
    try {
      await Promise.race([
        this.prisma.ping(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs).unref()),
      ]);
      return indicator.up();
    } catch (error) {
      // Never echo driver errors to clients: they can contain host names.
      const message = error instanceof Error && error.message === 'timeout' ? 'timeout' : 'unreachable';
      return indicator.down({ message });
    }
  }
}
