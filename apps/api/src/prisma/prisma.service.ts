import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, type PrismaClient } from '@crm/db';
import { ENV, type Env } from '../config/env';

/**
 * Owns the single Prisma client for this process.
 *
 * `client` connects as the database owner. Business code does not use it directly: tenant data
 * goes through TenantDb (row-level security enforced) and the few organisation-independent
 * lookups go through SystemDb.
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor(@Inject(ENV) env: Env) {
    this.client = createPrismaClient({
      connectionString: env.DATABASE_URL,
      maxConnections: env.DATABASE_POOL_MAX,
      ssl: env.DATABASE_SSL,
      sslCaFile: env.DATABASE_SSL_CA_FILE,
    });
  }

  /** Lightweight connectivity check used by the readiness endpoint. */
  async ping(): Promise<void> {
    await this.client.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
