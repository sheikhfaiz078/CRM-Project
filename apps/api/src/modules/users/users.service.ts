import { Injectable } from '@nestjs/common';
import type { Prisma } from '@crm/db';
import { z } from 'zod';
import { conflict, notFound, unprocessable } from '../../common/errors';
import { pageArgs, pagination, sortParam, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { email, optionalText, phone, text } from '../../common/schemas';
import { SystemDb, TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { IdentityAdmin } from '../auth/cognito.service';
import { AuditService } from '../core/audit.service';

export const listUsersQuery = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  roleId: z.uuid().optional(),
  permission: z
    .string()
    .max(60)
    .optional()
    .describe('Only members holding this permission, e.g. lead.receive'),
  sort: sortParam(['name', 'email', 'createdAt'], 'name'),
});
export const inviteUserBody = z.object({
  email,
  name: text(120),
  mobile: optionalText(20).pipe(phone.nullish()),
  roleIds: z.array(z.uuid()).min(1).max(10),
  managerUserId: z.uuid().nullish(),
});
export const updateMemberBody = z.object({
  roleIds: z.array(z.uuid()).min(1).max(10).optional(),
  managerUserId: z.uuid().nullable().optional(),
  status: z.enum(['active', 'disabled']).optional(),
});

const memberSelect = {
  id: true,
  status: true,
  createdAt: true,
  managerUserId: true,
  manager: { select: { id: true, name: true } },
  user: { select: { id: true, email: true, name: true, mobile: true, status: true, lastLoginAt: true } },
  roles: { select: { role: { select: { id: true, key: true, name: true } } } },
} satisfies Prisma.MembershipSelect;

type MemberRow = Prisma.MembershipGetPayload<{ select: typeof memberSelect }>;

function toMember(row: MemberRow) {
  return {
    id: row.user.id,
    membershipId: row.id,
    email: row.user.email,
    name: row.user.name,
    mobile: row.user.mobile,
    accountStatus: row.user.status,
    status: row.status,
    manager: row.manager,
    roles: row.roles.map((link) => link.role),
    lastLoginAt: row.user.lastLoginAt,
    joinedAt: row.createdAt,
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly audit: AuditService,
    private readonly identityAdmin: IdentityAdmin,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listUsersQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.MembershipWhereInput = {
        organizationId: ctx.organizationId,
        status: query.status,
        ...(query.roleId ? { roles: { some: { roleId: query.roleId } } } : {}),
        ...(query.permission
          ? { roles: { some: { role: { permissions: { some: { permissionKey: query.permission } } } } } }
          : {}),
        ...(query.q
          ? {
              user: {
                OR: [
                  { name: { contains: query.q, mode: 'insensitive' } },
                  { email: { contains: query.q, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
      };
      const orderBy = query.sort.map((s) =>
        s.field === 'createdAt' ? { createdAt: s.direction } : { user: { [s.field]: s.direction } },
      ) as Prisma.MembershipOrderByWithRelationInput[];
      const [rows, total] = await Promise.all([
        tx.membership.findMany({
          where,
          select: memberSelect,
          orderBy: [...orderBy, { id: 'asc' }],
          ...pageArgs(query),
        }),
        tx.membership.count({ where }),
      ]);
      return toPage(rows.map(toMember), total, query);
    });
  }

  get(ctx: AuthContext, userId: string) {
    return this.db.run(ctx.organizationId, async (tx) => toMember(await this.findMember(tx, ctx, userId)));
  }

  async invite(ctx: AuthContext, body: z.infer<typeof inviteUserBody>) {
    await this.db.run(ctx.organizationId, async (tx) => {
      await this.assertRoles(tx, ctx, body.roleIds);
      if (body.managerUserId) {
        await this.findMember(tx, ctx, body.managerUserId);
      }
    });

    // The user directory is global (one person, many organisations), so it is maintained by
    // system code; the membership itself is created under row-level security below.
    const user = await this.system.client.user.upsert({
      where: { email: body.email },
      create: { email: body.email, name: body.name, mobile: body.mobile ?? null },
      update: {},
    });

    const member = await this.db.run(ctx.organizationId, async (tx) => {
      const existing = await tx.membership.findUnique({
        where: { organizationId_userId: { organizationId: ctx.organizationId, userId: user.id } },
      });
      if (existing) {
        throw conflict('ALREADY_MEMBER', 'This person is already a member of the organisation');
      }
      const created = await tx.membership.create({
        data: {
          organizationId: ctx.organizationId,
          userId: user.id,
          managerUserId: body.managerUserId ?? null,
          roles: { create: body.roleIds.map((roleId) => ({ organizationId: ctx.organizationId, roleId })) },
        },
        select: memberSelect,
      });
      const result = toMember(created);
      await this.audit.record(tx, ctx, {
        action: 'user.invited',
        entityType: 'user',
        entityId: user.id,
        after: result,
      });
      return result;
    });

    const identityInvitation = user.cognitoSub
      ? 'already_registered'
      : await this.identityAdmin.inviteUser(user.email, user.name);
    return { ...member, identityInvitation };
  }

  update(ctx: AuthContext, userId: string, body: z.infer<typeof updateMemberBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findMember(tx, ctx, userId);
      if (userId === ctx.userId && body.status === 'disabled') {
        throw unprocessable('CANNOT_DISABLE_SELF', 'You cannot disable your own account');
      }
      if (body.managerUserId) {
        if (body.managerUserId === userId) {
          throw unprocessable('INVALID_MANAGER', 'A user cannot be their own manager');
        }
        await this.findMember(tx, ctx, body.managerUserId);
        if (await this.isInTeamOf(tx, ctx.organizationId, userId, body.managerUserId)) {
          throw unprocessable('INVALID_MANAGER', 'This would create a reporting loop');
        }
      }
      if (body.roleIds) {
        await this.assertRoles(tx, ctx, body.roleIds);
        await tx.membershipRole.deleteMany({ where: { membershipId: before.id } });
        await tx.membershipRole.createMany({
          data: body.roleIds.map((roleId) => ({
            organizationId: ctx.organizationId,
            membershipId: before.id,
            roleId,
          })),
        });
      }
      const after = await tx.membership.update({
        where: { id: before.id },
        data: { managerUserId: body.managerUserId, status: body.status },
        select: memberSelect,
      });
      await this.assertAdministratorRemains(tx, ctx);
      await this.audit.record(tx, ctx, {
        action: 'user.updated',
        entityType: 'user',
        entityId: userId,
        before: toMember(before),
        after: toMember(after),
      });
      return toMember(after);
    });
  }

  private async findMember(tx: Tx, ctx: AuthContext, userId: string) {
    const member = await tx.membership.findFirst({
      where: { organizationId: ctx.organizationId, userId },
      select: memberSelect,
    });
    if (!member) {
      throw notFound('User');
    }
    return member;
  }

  private async assertRoles(tx: Tx, ctx: AuthContext, roleIds: string[]) {
    const found = await tx.role.count({ where: { organizationId: ctx.organizationId, id: { in: roleIds } } });
    if (found !== new Set(roleIds).size) {
      throw unprocessable('INVALID_ROLE', 'One or more roles do not exist in this organisation');
    }
  }

  /** True when `candidate` reports (directly or indirectly) to `userId`. */
  private async isInTeamOf(
    tx: Tx,
    organizationId: string,
    userId: string,
    candidate: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<{ found: boolean }[]>`
      WITH RECURSIVE team AS (
        SELECT user_id FROM memberships WHERE organization_id = ${organizationId}::uuid AND manager_user_id = ${userId}::uuid
        UNION
        SELECT m.user_id FROM memberships m JOIN team t ON m.manager_user_id = t.user_id
        WHERE m.organization_id = ${organizationId}::uuid
      )
      SELECT EXISTS (SELECT 1 FROM team WHERE user_id = ${candidate}::uuid) AS found`;
    return rows[0]?.found === true;
  }

  /** Never leave an organisation without an active member who can manage users and roles. */
  private async assertAdministratorRemains(tx: Tx, ctx: AuthContext) {
    const admins = await tx.membership.count({
      where: {
        organizationId: ctx.organizationId,
        status: 'active',
        AND: [
          { roles: { some: { role: { permissions: { some: { permissionKey: 'user.manage' } } } } } },
          { roles: { some: { role: { permissions: { some: { permissionKey: 'role.manage' } } } } } },
        ],
      },
    });
    if (admins === 0) {
      throw unprocessable(
        'LAST_ADMINISTRATOR',
        'At least one active member must keep user and role management rights',
      );
    }
  }
}
