import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@crm/db';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { TenantDb } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { ScopeService } from '../access/scope.service';
import { rangeQuery, resolveRange } from '../reports/report-range';

export const executivesQuery = z.object({
  ...rangeQuery,
  q: z.string().trim().max(100).optional().describe('Name, e-mail or employee ID'),
  userId: z.uuid().optional(),
  managerUserId: z.uuid().optional(),
  status: z.enum(['active', 'disabled']).optional(),
});

interface ExecutiveRow {
  id: string;
  name: string;
  email: string;
  status: 'active' | 'disabled';
  employeeId: string | null;
  designation: string | null;
  department: string | null;
  territory: string | null;
  joiningDate: string | null;
  managerId: string | null;
  managerName: string | null;
  openLeads: number;
  leadsAssigned: number;
  newLeads: number;
  contacted: number;
  followUpsDone: number;
  followUpsPending: number;
  followUpsOverdue: number;
  quotationsSent: number;
  quotationValue: string;
  won: number;
  lost: number;
  totalSales: string;
}

/**
 * Sales executives (members who receive leads) with their profile and performance for a period.
 * Each viewer sees the executives their report.read scope covers: executives see themselves,
 * managers their team, administrators everyone.
 */
@Injectable()
export class ExecutivesService {
  constructor(
    private readonly db: TenantDb,
    private readonly scopes: ScopeService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof executivesQuery>) {
    const range = resolveRange(query, ctx.timezone);
    return this.db.run(
      ctx.organizationId,
      async (tx) => {
        const ids = await this.scopes.userIds(tx, ctx, 'report.read');
        const like = query.q ? `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
        const rows = await tx.$queryRaw<ExecutiveRow[]>`
          SELECT u.id, u.name, u.email, m.status::text AS status, m.employee_id AS "employeeId",
                 m.designation, m.department, m.territory, to_char(m.joining_date, 'YYYY-MM-DD') AS "joiningDate",
                 m.manager_user_id AS "managerId", mgr.name AS "managerName",
            (SELECT COUNT(*) FROM leads l WHERE l.organization_id = m.organization_id AND l.deleted_at IS NULL
               AND l.assigned_to_id = u.id AND l.status NOT IN ('won', 'lost'))::int AS "openLeads",
            (SELECT COUNT(*) FROM lead_assignments a WHERE a.organization_id = m.organization_id AND a.user_id = u.id
               AND a.assigned_at >= ${range.start} AND a.assigned_at < ${range.end})::int AS "leadsAssigned",
            (SELECT COUNT(*) FROM leads l WHERE l.organization_id = m.organization_id AND l.deleted_at IS NULL
               AND l.assigned_to_id = u.id AND l.created_at >= ${range.start} AND l.created_at < ${range.end})::int AS "newLeads",
            (SELECT COUNT(*) FROM leads l WHERE l.organization_id = m.organization_id AND l.deleted_at IS NULL
               AND l.assigned_to_id = u.id AND l.last_contacted_at >= ${range.start} AND l.last_contacted_at < ${range.end})::int AS contacted,
            (SELECT COUNT(*) FROM follow_ups f WHERE f.organization_id = m.organization_id AND f.assigned_to_id = u.id
               AND f.status = 'done' AND f.completed_at >= ${range.start} AND f.completed_at < ${range.end})::int AS "followUpsDone",
            (SELECT COUNT(*) FROM follow_ups f WHERE f.organization_id = m.organization_id AND f.assigned_to_id = u.id
               AND f.status = 'pending')::int AS "followUpsPending",
            (SELECT COUNT(*) FROM follow_ups f WHERE f.organization_id = m.organization_id AND f.assigned_to_id = u.id
               AND f.status = 'pending' AND f.due_at < now())::int AS "followUpsOverdue",
            (SELECT COUNT(*) FROM quotations q WHERE q.organization_id = m.organization_id AND q.owner_id = u.id
               AND q.sent_at >= ${range.start} AND q.sent_at < ${range.end})::int AS "quotationsSent",
            (SELECT COALESCE(SUM(q.grand_total), 0) FROM quotations q WHERE q.organization_id = m.organization_id
               AND q.owner_id = u.id AND q.sent_at >= ${range.start} AND q.sent_at < ${range.end})::numeric(14,2)::text AS "quotationValue",
            (SELECT COUNT(*) FROM leads l WHERE l.organization_id = m.organization_id AND l.deleted_at IS NULL
               AND l.assigned_to_id = u.id AND l.status = 'won' AND l.won_at >= ${range.start} AND l.won_at < ${range.end})::int AS won,
            (SELECT COUNT(*) FROM leads l WHERE l.organization_id = m.organization_id AND l.deleted_at IS NULL
               AND l.assigned_to_id = u.id AND l.status = 'lost' AND l.updated_at >= ${range.start} AND l.updated_at < ${range.end})::int AS lost,
            (SELECT COALESCE(SUM(t.grand_total), 0) FROM tax_invoices t LEFT JOIN quotations q ON q.id = t.quotation_id
               WHERE t.organization_id = m.organization_id AND t.status = 'issued'
                 AND t.invoice_date BETWEEN ${range.from}::date AND ${range.to}::date
                 AND COALESCE(q.owner_id, t.created_by_id) = u.id)::numeric(14,2)::text AS "totalSales"
          FROM memberships m
          JOIN users u ON u.id = m.user_id
          LEFT JOIN users mgr ON mgr.id = m.manager_user_id
          WHERE m.organization_id = ${ctx.organizationId}::uuid
            AND (${ids}::uuid[] IS NULL OR m.user_id = ANY(${ids}::uuid[]))
            AND EXISTS (SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.role_id = mr.role_id
                        WHERE mr.membership_id = m.id AND rp.permission_key = 'lead.receive')
            AND (${query.userId ?? null}::uuid IS NULL OR m.user_id = ${query.userId ?? null}::uuid)
            AND (${query.managerUserId ?? null}::uuid IS NULL OR m.manager_user_id = ${query.managerUserId ?? null}::uuid)
            AND (${query.status ?? null}::text IS NULL OR m.status::text = ${query.status ?? null}::text)
            AND (${like}::text IS NULL OR u.name ILIKE ${like} OR u.email ILIKE ${like} OR m.employee_id ILIKE ${like})
          ORDER BY u.name`;
        return {
          from: range.from,
          to: range.to,
          scope: this.scopes.scope(ctx, 'report.read'),
          data: rows.map((row) => ({
            ...row,
            conversionPercent:
              row.leadsAssigned > 0
                ? new Prisma.Decimal(row.won).mul(100).div(row.leadsAssigned).toDecimalPlaces(1).toNumber()
                : null,
          })),
        };
      },
      { timeoutMs: 30_000 },
    );
  }
}

@ApiTags('Sales executives')
@Controller('executives')
export class ExecutivesController {
  constructor(private readonly executives: ExecutivesService) {}

  @Get()
  @RequirePermission('report.read')
  @ApiOperation({
    summary: 'Sales executives with profile and performance for a period',
    description:
      'Leads assigned, new and contacted, follow-ups, quotations sent, won, lost, sales (issued invoices) ' +
      'and conversion. Executives see themselves, managers their team, administrators everyone.',
  })
  list(@Ctx() ctx: AuthContext, @Query({ schema: executivesQuery }) query: z.infer<typeof executivesQuery>) {
    return this.executives.list(ctx, query);
  }
}
