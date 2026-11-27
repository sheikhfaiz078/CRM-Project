import { Injectable } from '@nestjs/common';
import type { PermissionScope } from '@crm/db';
import { forbidden } from '../../common/errors';
import type { AuthContext } from '../../common/request-context';
import type { Tx } from '../../prisma/tenant-db.service';
import type { PermissionKey } from './permission-catalog';

/**
 * Applies permission scopes to data: `own` → records owned by the caller, `team` → the caller and
 * everyone reporting to them (directly or indirectly), `org` → the whole organisation.
 */
@Injectable()
export class ScopeService {
  scope(ctx: AuthContext, permission: PermissionKey): PermissionScope | undefined {
    return ctx.permissions.get(permission);
  }

  has(ctx: AuthContext, permission: PermissionKey): boolean {
    return ctx.permissions.has(permission);
  }

  require(ctx: AuthContext, permission: PermissionKey): PermissionScope {
    const scope = ctx.permissions.get(permission);
    if (!scope) {
      throw forbidden(`Requires the ${permission} permission`);
    }
    return scope;
  }

  /** User ids the caller may act on for this permission; `null` means no restriction (org scope). */
  async userIds(tx: Tx, ctx: AuthContext, permission: PermissionKey): Promise<string[] | null> {
    const scope = this.require(ctx, permission);
    if (scope === 'org') {
      return null;
    }
    if (scope === 'own') {
      return [ctx.userId];
    }
    return this.teamUserIds(tx, ctx);
  }

  /** Prisma where-fragment restricting `field` (an owner/assignee column) to the caller's scope. */
  async ownerWhere(
    tx: Tx,
    ctx: AuthContext,
    permission: PermissionKey,
    field: string,
  ): Promise<Record<string, unknown>> {
    const ids = await this.userIds(tx, ctx, permission);
    return ids === null ? {} : { [field]: { in: ids } };
  }

  async canActOn(
    tx: Tx,
    ctx: AuthContext,
    permission: PermissionKey,
    userId: string | null,
  ): Promise<boolean> {
    const ids = await this.userIds(tx, ctx, permission);
    return ids === null || (userId !== null && ids.includes(userId));
  }

  async teamUserIds(tx: Tx, ctx: AuthContext): Promise<string[]> {
    if (!ctx.teamUserIds) {
      const rows = await tx.$queryRaw<{ user_id: string }[]>`
        WITH RECURSIVE team AS (
          SELECT user_id FROM memberships
          WHERE organization_id = ${ctx.organizationId}::uuid AND user_id = ${ctx.userId}::uuid
          UNION
          SELECT m.user_id FROM memberships m
          JOIN team t ON m.manager_user_id = t.user_id
          WHERE m.organization_id = ${ctx.organizationId}::uuid
        )
        SELECT user_id FROM team`;
      ctx.teamUserIds = rows.map((row) => row.user_id);
    }
    return ctx.teamUserIds;
  }
}
