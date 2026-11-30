import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { conflict, notFound, unprocessable } from '../../common/errors';
import type { AuthContext } from '../../common/request-context';
import { pagination, toPage } from '../../common/pagination';
import { idParam, optionalText, text } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { AuditService } from '../core/audit.service';
import { Ctx, RequirePermission } from './access.decorators';
import { allowedScopes, isPermissionKey, PERMISSION_CATALOG } from './permission-catalog';

const grant = z.object({
  permission: z.string().refine(isPermissionKey, 'is not a known permission'),
  scope: z.enum(['own', 'team', 'org']).default('org'),
});
const createRoleBody = z.object({
  name: text(100),
  description: optionalText(300),
  permissions: z.array(grant).max(PERMISSION_CATALOG.length),
});
const updateRoleBody = createRoleBody.partial();

type Grant = z.infer<typeof grant>;
const historyQuery = z.object({ ...pagination, roleId: z.uuid().optional() });

type AuditGrant = { permissionKey: string; scope: string };
type AuditRole = { id: string; name: string };

/** One entry of the permissions history. */
interface PermissionChange {
  id: string;
  at: Date;
  by: { id: string; name: string } | null;
  action: string;
  role: { id: string | null; name: string } | null;
  member: { id: string | null; name: string } | null;
  added: string[];
  removed: string[];
}

/** "lead.read (team)" style changes between two permission lists. */
function grantChanges(before: AuditGrant[] = [], after: AuditGrant[] = []) {
  const label = (g: AuditGrant) => `${g.permissionKey} (${g.scope})`;
  const was = new Map(before.map((g) => [g.permissionKey, g.scope]));
  const now = new Map(after.map((g) => [g.permissionKey, g.scope]));
  return {
    added: after.filter((g) => was.get(g.permissionKey) !== g.scope).map(label),
    removed: before.filter((g) => !now.has(g.permissionKey)).map(label),
  };
}

const roleInclude = {
  permissions: { select: { permissionKey: true, scope: true }, orderBy: { permissionKey: 'asc' as const } },
  _count: { select: { members: true } },
};

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 50) || 'role'
  );
}

@Injectable()
export class RolesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, (tx) =>
      tx.role.findMany({
        where: { organizationId: ctx.organizationId },
        include: roleInclude,
        orderBy: { name: 'asc' },
      }),
    );
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, (tx) => this.find(tx, ctx, id));
  }

  create(ctx: AuthContext, body: z.infer<typeof createRoleBody>) {
    const grants = this.validateGrants(body.permissions);
    return this.db.run(ctx.organizationId, async (tx) => {
      let key = slug(body.name);
      if (
        await tx.role.findUnique({
          where: { organizationId_key: { organizationId: ctx.organizationId, key } },
        })
      ) {
        key = `${key}_${Date.now().toString(36)}`;
      }
      const role = await tx.role.create({
        data: {
          organizationId: ctx.organizationId,
          key,
          name: body.name,
          description: body.description,
          permissions: {
            create: grants.map((g) => ({
              organizationId: ctx.organizationId,
              permissionKey: g.permission,
              scope: g.scope,
            })),
          },
        },
        include: roleInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'role.created',
        entityType: 'role',
        entityId: role.id,
        after: role,
      });
      return role;
    });
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateRoleBody>) {
    const grants = body.permissions ? this.validateGrants(body.permissions) : undefined;
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      if (before.key === 'admin') {
        throw unprocessable(
          'SYSTEM_ROLE_LOCKED',
          'The Administrator role always has every permission and cannot be edited',
        );
      }
      if (grants) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        await tx.rolePermission.createMany({
          data: grants.map((g) => ({
            organizationId: ctx.organizationId,
            roleId: id,
            permissionKey: g.permission,
            scope: g.scope,
          })),
        });
      }
      const after = await tx.role.update({
        where: { id },
        data: { name: body.name, description: body.description },
        include: roleInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'role.updated',
        entityType: 'role',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const role = await this.find(tx, ctx, id);
      if (role.isSystem) {
        throw unprocessable('SYSTEM_ROLE_LOCKED', 'Default roles cannot be deleted');
      }
      if (role._count.members > 0) {
        throw conflict('ROLE_IN_USE', 'Remove this role from all users before deleting it');
      }
      await tx.role.delete({ where: { id } });
      await this.audit.record(tx, ctx, {
        action: 'role.deleted',
        entityType: 'role',
        entityId: id,
        before: role,
      });
    });
  }

  /**
   * Who changed which permissions and role assignments, newest first (from the audit log): roles
   * created, changed or deleted, and roles given to or taken from people.
   */
  history(ctx: AuthContext, query: z.infer<typeof historyQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const rows = await tx.auditLog.findMany({
        where: {
          organizationId: ctx.organizationId,
          OR: [
            { entityType: 'role', ...(query.roleId ? { entityId: query.roleId } : {}) },
            { entityType: 'user', action: { in: ['user.invited', 'user.updated'] } },
          ],
        },
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      });
      const entries = rows.flatMap((row): PermissionChange[] => {
        const before = (row.before ?? {}) as Record<string, unknown>;
        const after = (row.after ?? {}) as Record<string, unknown>;
        if (row.entityType === 'role') {
          const changes = grantChanges(
            before.permissions as AuditGrant[] | undefined,
            after.permissions as AuditGrant[] | undefined,
          );
          return [
            {
              id: row.id,
              at: row.createdAt,
              by: row.user,
              action: row.action,
              role: { id: row.entityId, name: (after.name ?? before.name ?? '') as string },
              member: null,
              added: changes.added,
              removed: changes.removed,
            },
          ];
        }
        const was = ((before.roles ?? []) as AuditRole[]).map((r) => r.name);
        const now = ((after.roles ?? []) as AuditRole[]).map((r) => r.name);
        const added = now.filter((name) => !was.includes(name));
        const removed = was.filter((name) => !now.includes(name));
        if (added.length === 0 && removed.length === 0) return [];
        const roleIds = [...((before.roles ?? []) as AuditRole[]), ...((after.roles ?? []) as AuditRole[])];
        if (query.roleId && !roleIds.some((r) => r.id === query.roleId)) return [];
        return [
          {
            id: row.id,
            at: row.createdAt,
            by: row.user,
            action: row.action === 'user.invited' ? 'member.invited' : 'member.roles_changed',
            role: null,
            member: { id: row.entityId, name: (after.name ?? before.name ?? '') as string },
            added,
            removed,
          },
        ];
      });
      const page = entries.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
      return toPage(page, entries.length, query);
    });
  }

  private async find(tx: Tx, ctx: AuthContext, id: string) {
    const role = await tx.role.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: roleInclude,
    });
    if (!role) {
      throw notFound('Role');
    }
    return role;
  }

  private validateGrants(grants: Grant[]): Grant[] {
    const seen = new Set<string>();
    for (const item of grants) {
      if (seen.has(item.permission)) {
        throw unprocessable('DUPLICATE_PERMISSION', `${item.permission} is listed twice`);
      }
      seen.add(item.permission);
      if (isPermissionKey(item.permission) && !allowedScopes(item.permission).includes(item.scope)) {
        throw unprocessable('INVALID_SCOPE', `${item.permission} cannot be limited to "${item.scope}"`, [
          { path: item.permission, message: `allowed scopes: ${allowedScopes(item.permission).join(', ')}` },
        ]);
      }
    }
    return grants;
  }
}

@ApiTags('Roles and permissions')
@Controller()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions')
  @RequirePermission('role.read')
  @ApiOperation({ summary: 'The permission catalogue, with the scopes each permission supports' })
  permissions() {
    return PERMISSION_CATALOG.map((p) => ({ ...p, scopes: allowedScopes(p.key) }));
  }

  @Get('roles')
  @RequirePermission('role.read')
  @ApiOperation({ summary: 'List roles with their permissions and member counts' })
  list(@Ctx() ctx: AuthContext) {
    return this.roles.list(ctx);
  }

  @Get('roles/history')
  @RequirePermission('role.read')
  @ApiOperation({ summary: 'Permission and role assignment changes (audit history)' })
  history(@Ctx() ctx: AuthContext, @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>) {
    return this.roles.history(ctx, query);
  }

  @Get('roles/:id')
  @RequirePermission('role.read')
  @ApiOperation({ summary: 'Get a role' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: z.infer<typeof idParam>) {
    return this.roles.get(ctx, params.id);
  }

  @Post('roles')
  @RequirePermission('role.manage')
  @ApiOperation({ summary: 'Create a custom role' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: createRoleBody }) body: z.infer<typeof createRoleBody>) {
    return this.roles.create(ctx, body);
  }

  @Patch('roles/:id')
  @RequirePermission('role.manage')
  @ApiOperation({ summary: 'Rename a role or replace its permissions (the Administrator role is locked)' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: z.infer<typeof idParam>,
    @Body({ schema: updateRoleBody }) body: z.infer<typeof updateRoleBody>,
  ) {
    return this.roles.update(ctx, params.id, body);
  }

  @Delete('roles/:id')
  @RequirePermission('role.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a custom role that nobody holds' })
  async remove(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: z.infer<typeof idParam>,
  ): Promise<void> {
    await this.roles.remove(ctx, params.id);
  }
}
