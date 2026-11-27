import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { badRequest, forbidden } from '../../common/errors';
import type { AuthContext, UserIdentity } from '../../common/request-context';
import { SystemDb } from '../../prisma/tenant-db.service';
import { mergePermissions } from './permission-catalog';

const uuid = z.uuid();

/**
 * Resolves the signed-in Cognito identity to a CRM user and, for organisation endpoints, to an
 * active membership with its effective permissions. Uses SystemDb because the organisation is not
 * known yet; every query is filtered by the verified user id.
 */
@Injectable()
export class SessionService {
  constructor(private readonly system: SystemDb) {}

  async identity(cognitoSub: string): Promise<UserIdentity> {
    const user = await this.system.client.user.findUnique({
      where: { cognitoSub },
      select: { id: true, email: true, name: true, status: true },
    });
    if (!user) {
      throw forbidden(
        'Your sign-in is valid but no CRM account is linked to it. Ask an administrator to invite you.',
        'ACCOUNT_NOT_LINKED',
      );
    }
    if (user.status === 'disabled') {
      throw forbidden('Your account is disabled', 'ACCOUNT_DISABLED');
    }
    return { userId: user.id, email: user.email, name: user.name, cognitoSub };
  }

  async memberContext(
    identity: UserIdentity,
    organizationId: string | undefined,
  ): Promise<Omit<AuthContext, 'requestId' | 'ip' | 'userAgent'>> {
    if (organizationId !== undefined && !uuid.safeParse(organizationId).success) {
      throw badRequest('INVALID_ORGANIZATION', 'X-Organization-Id must be a UUID');
    }
    const memberships = await this.system.client.membership.findMany({
      where: {
        userId: identity.userId,
        status: 'active',
        organization: { status: 'active' },
        ...(organizationId ? { organizationId } : {}),
      },
      include: {
        organization: { select: { timezone: true } },
        roles: { include: { role: { include: { permissions: true } } } },
      },
      take: 2,
    });
    if (memberships.length === 0) {
      throw forbidden('You are not an active member of this organisation', 'NOT_A_MEMBER');
    }
    if (!organizationId && memberships.length > 1) {
      throw badRequest(
        'ORGANIZATION_REQUIRED',
        'You belong to several organisations; choose one with the X-Organization-Id header',
      );
    }
    const membership = memberships[0];
    return {
      userId: identity.userId,
      email: identity.email,
      name: identity.name,
      organizationId: membership.organizationId,
      membershipId: membership.id,
      timezone: membership.organization.timezone,
      permissions: mergePermissions(membership.roles.flatMap((link) => link.role.permissions)),
    };
  }
}
