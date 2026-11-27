import { Injectable } from '@nestjs/common';
import type { Tx } from '../../prisma/tenant-db.service';

export interface NotificationInput {
  type: string;
  title: string;
  body?: string;
  entityType?: string;
  entityId?: string;
}

/** Creates in-app notifications inside the caller's transaction. */
@Injectable()
export class Notifier {
  async notify(
    tx: Tx,
    organizationId: string,
    userIds: (string | null | undefined)[],
    input: NotificationInput,
  ) {
    const recipients = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
    if (recipients.length === 0) {
      return;
    }
    await tx.notification.createMany({
      data: recipients.map((userId) => ({
        organizationId,
        userId,
        type: input.type,
        title: input.title.slice(0, 200),
        body: input.body?.slice(0, 1000),
        entityType: input.entityType,
        entityId: input.entityId,
      })),
    });
  }

  /** Active members holding a permission (e.g. notify everyone who can assign leads). */
  async usersWithPermission(tx: Tx, organizationId: string, permissionKey: string): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: {
        organizationId,
        status: 'active',
        roles: { some: { role: { permissions: { some: { permissionKey } } } } },
      },
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }
}
