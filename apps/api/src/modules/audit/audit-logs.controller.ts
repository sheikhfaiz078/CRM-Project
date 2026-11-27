import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@crm/db';
import { z } from 'zod';
import { dateOnly } from '../../common/dates';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { isoDate } from '../../common/schemas';
import { TenantDb } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';

const auditQuery = z.object({
  ...pagination,
  entityType: z.string().max(60).optional(),
  entityId: z.uuid().optional(),
  userId: z.uuid().optional(),
  action: z.string().max(60).optional(),
  from: isoDate.optional(),
  to: isoDate.optional().describe('Inclusive end date'),
  sort: sortParam(['createdAt'], '-createdAt'),
});

@ApiTags('Audit log')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly db: TenantDb) {}

  @Get()
  @RequirePermission('audit.read')
  @ApiOperation({
    summary: 'Search the append-only audit trail (who changed what, with before/after values)',
  })
  list(@Ctx() ctx: AuthContext, @Query({ schema: auditQuery }) query: z.infer<typeof auditQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.AuditLogWhereInput = {
        organizationId: ctx.organizationId,
        entityType: query.entityType,
        entityId: query.entityId,
        userId: query.userId,
        action: query.action,
        createdAt: {
          gte: query.from ? dateOnly(query.from) : undefined,
          lt: query.to ? new Date(dateOnly(query.to).getTime() + 86_400_000) : undefined,
        },
      };
      const [rows, total] = await Promise.all([
        tx.auditLog.findMany({
          where,
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: toOrderBy(query.sort),
          ...pageArgs(query),
        }),
        tx.auditLog.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }
}
