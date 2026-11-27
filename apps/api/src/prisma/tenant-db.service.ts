import { Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@crm/db';
import { PrismaService } from './prisma.service';

export type Tx = Prisma.TransactionClient;

export interface TenantTxOptions {
  timeoutMs?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

/**
 * Runs work for one organisation inside a database transaction as the restricted role `crm_app`
 * with `app.current_org_id` set. PostgreSQL row-level security then hides and protects every
 * row of other organisations, even if a query forgets an organisation filter.
 *
 * Services still filter by organization_id explicitly (defence in depth).
 */
@Injectable()
export class TenantDb {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(organizationId: string, work: (tx: Tx) => Promise<T>, options: TenantTxOptions = {}): Promise<T> {
    return this.prisma.client.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('role', 'crm_app', true), set_config('app.current_org_id', ${organizationId}, true)`;
        return work(tx);
      },
      { timeout: options.timeoutMs ?? 15_000, maxWait: 5_000, isolationLevel: options.isolationLevel },
    );
  }
}

/**
 * Organisation-independent access as the table owner (no row-level security). Only for:
 * resolving the signed-in user and their memberships, the global user directory, public QR
 * codes, incoming webhooks and organisation set-up. Every use must be reviewed; grep `SystemDb`.
 */
@Injectable()
export class SystemDb {
  constructor(private readonly prisma: PrismaService) {}

  get client(): PrismaClient {
    return this.prisma.client;
  }
}
