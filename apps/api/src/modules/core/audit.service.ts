import { Injectable } from '@nestjs/common';
import { Prisma } from '@crm/db';
import { auditJson } from '../../common/json';
import type { AuthContext } from '../../common/request-context';
import type { Tx } from '../../prisma/tenant-db.service';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

/** Who caused a change when there is no signed-in user (public form, webhook, set-up script). */
export interface SystemActor {
  organizationId: string;
  userId?: null;
  requestId?: string;
  ip?: string;
  userAgent?: string;
}

const json = (value: unknown) =>
  value === undefined ? undefined : ((auditJson(value) as Prisma.InputJsonValue | null) ?? Prisma.DbNull);

/**
 * Append-only audit trail. Always called with the same transaction as the change, so an audit
 * entry exists exactly when the change was committed.
 */
@Injectable()
export class AuditService {
  async record(tx: Tx, actor: AuthContext | SystemActor, entry: AuditEntry): Promise<void> {
    await tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        userId: actor.userId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        before: json(entry.before),
        after: json(entry.after),
        ip: actor.ip?.slice(0, 45),
        userAgent: actor.userAgent?.slice(0, 300),
        requestId: actor.requestId?.slice(0, 64),
      },
    });
  }
}
