import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';

export interface CreatePrismaClientOptions {
  /** PostgreSQL connection string, e.g. from the DATABASE_URL environment variable. */
  connectionString: string;
  /** Maximum connections in this process's pool. */
  maxConnections?: number;
}

/**
 * Creates a Prisma client that talks to PostgreSQL through the node-postgres driver adapter
 * (required by Prisma 7). One client per process; close it with `$disconnect()` on shutdown.
 */
export function createPrismaClient(options: CreatePrismaClientOptions): PrismaClient {
  if (!options.connectionString) {
    throw new Error('DATABASE_URL is not set');
  }
  const adapter = new PrismaPg({
    connectionString: options.connectionString,
    max: options.maxConnections ?? 10,
  });
  return new PrismaClient({ adapter });
}
