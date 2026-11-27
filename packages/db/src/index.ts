import { readFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';

export type DatabaseSslMode = 'disable' | 'require' | 'verify-full';

export interface CreatePrismaClientOptions {
  /** PostgreSQL connection string, e.g. from the DATABASE_URL environment variable. */
  connectionString: string;
  /** Maximum connections in this process's pool. */
  maxConnections?: number;
  /**
   * TLS mode. Use "verify-full" with the Amazon RDS CA bundle in AWS so the server certificate
   * and host name are checked; "require" encrypts without verifying; "disable" for local Docker.
   */
  ssl?: DatabaseSslMode;
  /** Path to the CA bundle (PEM) used with "verify-full". */
  sslCaFile?: string;
}

function sslConfig(mode: DatabaseSslMode | undefined, caFile: string | undefined) {
  if (!mode || mode === 'disable') {
    return undefined;
  }
  if (mode === 'require') {
    return { rejectUnauthorized: false };
  }
  if (!caFile) {
    throw new Error('A CA bundle file is required for ssl=verify-full');
  }
  return { rejectUnauthorized: true, ca: readFileSync(caFile, 'utf8') };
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
    ssl: sslConfig(options.ssl, options.sslCaFile),
  });
  return new PrismaClient({ adapter });
}
