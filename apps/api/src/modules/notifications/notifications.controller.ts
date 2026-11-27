import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { notFound } from '../../common/errors';
import { pageArgs, pagination, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, queryBoolean } from '../../common/schemas';
import { TenantDb } from '../../prisma/tenant-db.service';
import { Ctx, Member } from '../access/access.decorators';

const listQuery = z.object({ ...pagination, unreadOnly: queryBoolean.optional() });

/** Each member sees only their own notifications. */
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly db: TenantDb) {}

  @Get()
  @Member()
  @ApiOperation({ summary: 'My notifications, newest first' })
  list(@Ctx() ctx: AuthContext, @Query({ schema: listQuery }) query: z.infer<typeof listQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where = {
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        ...(query.unreadOnly ? { readAt: null } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.notification.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...pageArgs(query),
        }),
        tx.notification.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  @Get('unread-count')
  @Member()
  @ApiOperation({ summary: 'Number of unread notifications (for the bell badge)' })
  async unreadCount(@Ctx() ctx: AuthContext) {
    const count = await this.db.run(ctx.organizationId, (tx) =>
      tx.notification.count({
        where: { organizationId: ctx.organizationId, userId: ctx.userId, readAt: null },
      }),
    );
    return { count };
  }

  @Post(':id/read')
  @Member()
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark one notification as read' })
  async markRead(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: z.infer<typeof idParam>,
  ): Promise<void> {
    await this.db.run(ctx.organizationId, async (tx) => {
      const result = await tx.notification.updateMany({
        where: { id: params.id, organizationId: ctx.organizationId, userId: ctx.userId },
        data: { readAt: new Date() },
      });
      if (result.count === 0) {
        throw notFound('Notification');
      }
    });
  }

  @Post('read-all')
  @Member()
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark all my notifications as read' })
  async markAllRead(@Ctx() ctx: AuthContext): Promise<void> {
    await this.db.run(ctx.organizationId, (tx) =>
      tx.notification.updateMany({
        where: { organizationId: ctx.organizationId, userId: ctx.userId, readAt: null },
        data: { readAt: new Date() },
      }),
    );
  }
}
