import { Injectable } from '@nestjs/common';
import type { Prisma } from '@crm/db';
import { z } from 'zod';
import { toDay } from '../../common/dates';
import { conflict, forbidden, notFound, unprocessable } from '../../common/errors';
import { phoneE164 } from '../../common/india';
import { pageArgs, pagination, sortParam, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { email, isoDate, optionalText, text } from '../../common/schemas';
import { SystemDb, TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { ScopeService } from '../access/scope.service';
import { IdentityAdmin } from '../auth/cognito.service';
import { AuditService } from '../core/audit.service';

export const listUsersQuery = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().describe('Name, e-mail or employee ID'),
  status: z.enum(['active', 'disabled']).optional(),
  roleId: z.uuid().optional(),
  managerUserId: z.uuid().optional(),
  department: z.string().trim().max(100).optional(),
  territory: z.string().trim().max(100).optional().describe('Members whose territory mentions this text'),
  permission: z
    .string()
    .max(60)
    .optional()
    .describe('Only members holding this permission, e.g. lead.receive'),
  sort: sortParam(['name', 'email', 'createdAt'], 'name'),
});

const optionalPhone = z
  .union([z.literal(''), phoneE164])
  .transform((value) => (value === '' ? null : value))
  .nullish();

/** Staff profile kept per organisation. Employee IDs are stored upper-case. */
const profileFields = {
  employeeId: optionalText(40).transform((value) => (value ? value.toUpperCase() : value)),
  designation: optionalText(100),
  department: optionalText(100),
  territory: optionalText(200),
  joiningDate: isoDate.nullish(),
};

export const inviteUserBody = z.object({
  email,
  name: text(120),
  mobile: optionalPhone.describe('Indian mobile or with country code; some sign-in setups require it'),
  roleIds: z.array(z.uuid()).min(1).max(10),
  managerUserId: z.uuid().nullish(),
  ...profileFields,
});
export const updateMemberBody = z.object({
  name: text(120).optional().describe('Only for people who belong to this organisation alone'),
  mobile: optionalPhone.describe('Only for people who belong to this organisation alone'),
  roleIds: z.array(z.uuid()).min(1).max(10).optional(),
  managerUserId: z.uuid().nullable().optional(),
  status: z.enum(['active', 'disabled']).optional(),
  ...profileFields,
});

const memberSelect = {
  id: true,
  status: true,
  createdAt: true,
  managerUserId: true,
  employeeId: true,
  designation: true,
  department: true,
  territory: true,
  joiningDate: true,
  manager: { select: { id: true, name: true } },
  user: {
    select: {
      id: true,
      email: true,
      name: true,
      mobile: true,
      status: true,
      lastLoginAt: true,
      cognitoSub: true,
    },
  },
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
    /** invited: has not signed in yet; active; disabled (everywhere). */
    accountStatus: row.user.status,
    /** Access to this organisation. */
    status: row.status,
    manager: row.manager,
    roles: row.roles.map((link) => link.role),
    lastLoginAt: row.user.lastLoginAt,
    joinedAt: row.createdAt,
    employeeId: row.employeeId,
    designation: row.designation,
    department: row.department,
    territory: row.territory,
    joiningDate: toDay(row.joiningDate),
  };
}

type Member = ReturnType<typeof toMember>;
const PRIVATE_FIELDS = ['mobile', 'employeeId', 'joiningDate', 'lastLoginAt'] as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly audit: AuditService,
    private readonly identityAdmin: IdentityAdmin,
    private readonly scopes: ScopeService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listUsersQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.MembershipWhereInput = {
        organizationId: ctx.organizationId,
        status: query.status,
        managerUserId: query.managerUserId,
        department: query.department ? { equals: query.department, mode: 'insensitive' } : undefined,
        territory: query.territory ? { contains: query.territory, mode: 'insensitive' } : undefined,
        AND: [
          query.roleId ? { roles: { some: { roleId: query.roleId } } } : {},
          query.permission
            ? { roles: { some: { role: { permissions: { some: { permissionKey: query.permission } } } } } }
            : {},
          query.q
            ? {
                OR: [
                  { user: { name: { contains: query.q, mode: 'insensitive' } } },
                  { user: { email: { contains: query.q, mode: 'insensitive' } } },
                  { employeeId: { contains: query.q.toUpperCase() } },
                ],
              }
            : {},
        ],
      };
      const orderBy = query.sort.map((s) =>
        s.field === 'createdAt' ? { createdAt: s.direction } : { user: { [s.field]: s.direction } },
      ) as Prisma.MembershipOrderByWithRelationInput[];
      const [rows, total, visible] = await Promise.all([
        tx.membership.findMany({
          where,
          select: memberSelect,
          orderBy: [...orderBy, { id: 'asc' }],
          ...pageArgs(query),
        }),
        tx.membership.count({ where }),
        this.privateVisible(tx, ctx),
      ]);
      return toPage(
        rows.map((row) => this.present(toMember(row), visible)),
        total,
        query,
      );
    });
  }

  async get(ctx: AuthContext, userId: string) {
    const member = await this.db.run(ctx.organizationId, async (tx) =>
      this.present(toMember(await this.findMember(tx, ctx, userId)), await this.privateVisible(tx, ctx)),
    );
    // Name and mobile belong to the person; they are editable here only if nobody else shares them.
    const memberships = await this.system.client.membership.count({ where: { userId } });
    return { ...member, personShared: memberships > 1 };
  }

  async invite(ctx: AuthContext, body: z.infer<typeof inviteUserBody>) {
    await this.db.run(ctx.organizationId, async (tx) => {
      await this.assertRoles(tx, ctx, body.roleIds, []);
      if (body.managerUserId) {
        await this.findMember(tx, ctx, body.managerUserId);
      }
      await this.assertEmployeeIdFree(tx, ctx, body.employeeId);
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
          ...this.profileColumns(body),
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
      : await this.identityAdmin.inviteUser(user.email, user.name, user.mobile ?? body.mobile);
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
      if (body.employeeId && body.employeeId !== before.employeeId) {
        await this.assertEmployeeIdFree(tx, ctx, body.employeeId);
      }
      // Changing someone holding the Administrator role (or giving it) is for administrators only.
      const heldRoleIds = before.roles.map((link) => link.role.id);
      if (before.roles.some((link) => link.role.key === 'admin') && !ctx.permissions.has('role.manage')) {
        throw forbidden('Only an administrator can change another administrator', 'ADMIN_ROLE_RESTRICTED');
      }
      if (body.roleIds) {
        await this.assertRoles(tx, ctx, body.roleIds, heldRoleIds);
        await tx.membershipRole.deleteMany({ where: { membershipId: before.id } });
        await tx.membershipRole.createMany({
          data: body.roleIds.map((roleId) => ({
            organizationId: ctx.organizationId,
            membershipId: before.id,
            roleId,
          })),
        });
      }
      let after = await tx.membership.update({
        where: { id: before.id },
        data: { managerUserId: body.managerUserId, status: body.status, ...this.profileColumns(body) },
        select: memberSelect,
      });
      await this.assertAdministratorRemains(tx, ctx);
      if (body.name !== undefined || body.mobile !== undefined) {
        await this.updatePerson(userId, body);
        after = await this.findMember(tx, ctx, userId);
      }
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

  /** Sends the Cognito invitation again (new temporary password) to someone who never signed in. */
  async resendInvitation(ctx: AuthContext, userId: string) {
    const member = await this.db.run(ctx.organizationId, async (tx) => {
      const found = toMember(await this.findMember(tx, ctx, userId));
      await this.audit.record(tx, ctx, {
        action: 'user.invitation_resent',
        entityType: 'user',
        entityId: userId,
      });
      return found;
    });
    if (member.accountStatus !== 'invited') {
      throw unprocessable(
        'ALREADY_SIGNED_IN',
        'This person has already signed in; send a password reset instead',
      );
    }
    return { identityInvitation: await this.identityAdmin.resendInvitation(member.email) };
  }

  /** Cognito e-mails the person a reset code. The CRM never sees, sets or stores passwords. */
  async resetPassword(ctx: AuthContext, userId: string) {
    const row = await this.db.run(ctx.organizationId, async (tx) => {
      const found = await this.findMember(tx, ctx, userId);
      if (found.roles.some((link) => link.role.key === 'admin') && !ctx.permissions.has('role.manage')) {
        throw forbidden('Only an administrator can reset an administrator', 'ADMIN_ROLE_RESTRICTED');
      }
      await this.audit.record(tx, ctx, {
        action: 'user.password_reset_requested',
        entityType: 'user',
        entityId: userId,
      });
      return found;
    });
    if (!row.user.cognitoSub) {
      throw unprocessable(
        'NOT_SIGNED_IN_YET',
        'This person has not signed in yet; resend the invitation instead',
      );
    }
    return { passwordReset: await this.identityAdmin.resetPassword(row.user.cognitoSub) };
  }

  /**
   * Mobile numbers, employee IDs, joining dates and last sign-in are visible to people who manage
   * users, to the person themselves and to their managers; others see names and roles only.
   */
  private async privateVisible(tx: Tx, ctx: AuthContext): Promise<Set<string> | 'all'> {
    if (ctx.permissions.has('user.manage')) return 'all';
    const team = await this.scopes.teamUserIds(tx, ctx);
    return new Set([ctx.userId, ...team]);
  }

  private present(member: Member, visible: Set<string> | 'all') {
    if (visible === 'all' || visible.has(member.id)) return member;
    const redacted: Record<string, unknown> = { ...member };
    for (const field of PRIVATE_FIELDS) redacted[field] = null;
    return redacted as Member;
  }

  private profileColumns(body: {
    employeeId?: string | null;
    designation?: string | null;
    department?: string | null;
    territory?: string | null;
    joiningDate?: string | null;
  }) {
    return {
      employeeId: body.employeeId,
      designation: body.designation,
      department: body.department,
      territory: body.territory,
      joiningDate:
        body.joiningDate === undefined ? undefined : body.joiningDate ? new Date(body.joiningDate) : null,
    };
  }

  /** Name and mobile live on the person, shared by every organisation they belong to. */
  private async updatePerson(userId: string, body: { name?: string; mobile?: string | null }) {
    const memberships = await this.system.client.membership.count({ where: { userId } });
    if (memberships > 1) {
      throw unprocessable(
        'SHARED_PERSON',
        'This person also belongs to another organisation; they change their name and mobile themselves',
      );
    }
    await this.system.client.user.update({
      where: { id: userId },
      data: { name: body.name, mobile: body.mobile },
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

  private async assertEmployeeIdFree(tx: Tx, ctx: AuthContext, employeeId: string | null | undefined) {
    if (!employeeId) return;
    const taken = await tx.membership.findFirst({
      where: { organizationId: ctx.organizationId, employeeId },
      select: { user: { select: { name: true } } },
    });
    if (taken) {
      throw conflict('EMPLOYEE_ID_TAKEN', `Employee ID ${employeeId} already belongs to ${taken.user.name}`, [
        { path: 'employeeId', message: 'is already used' },
      ]);
    }
  }

  /**
   * Roles must exist in this organisation. Without role.manage, nobody can hand out the
   * Administrator role or a role carrying permissions they do not hold themselves.
   */
  private async assertRoles(tx: Tx, ctx: AuthContext, roleIds: string[], alreadyHeld: string[]) {
    const roles = await tx.role.findMany({
      where: { organizationId: ctx.organizationId, id: { in: roleIds } },
      select: { id: true, key: true, name: true, permissions: { select: { permissionKey: true } } },
    });
    if (roles.length !== new Set(roleIds).size) {
      throw unprocessable('INVALID_ROLE', 'One or more roles do not exist in this organisation');
    }
    if (ctx.permissions.has('role.manage')) return;
    for (const role of roles.filter((r) => !alreadyHeld.includes(r.id))) {
      if (role.key === 'admin') {
        throw forbidden('Only an administrator can give the Administrator role', 'ADMIN_ROLE_RESTRICTED');
      }
      const missing = role.permissions.find(
        (p) => !ctx.permissions.has(p.permissionKey as Parameters<typeof ctx.permissions.has>[0]),
      );
      if (missing) {
        throw forbidden(
          `You cannot give the ${role.name} role: it includes ${missing.permissionKey}, which you do not have`,
          'ROLE_EXCEEDS_YOUR_PERMISSIONS',
        );
      }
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
