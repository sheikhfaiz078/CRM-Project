import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { dayRange, localDate } from '../../common/dates';
import type { AuthContext } from '../../common/request-context';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { ScopeService } from '../access/scope.service';
import { rangeQuery, resolveRange } from './report-range';

const summaryQuery = z.object(rangeQuery);
const chartsQuery = z.object({ months: z.coerce.number().int().min(1).max(24).default(6) });

/**
 * Live dashboard figures. Sales figures follow the dashboard.read scope (own / team / org);
 * financial figures are included only for members who can read invoices and payments.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly db: TenantDb,
    private readonly scopes: ScopeService,
  ) {}

  summary(ctx: AuthContext, query: z.infer<typeof summaryQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const range = resolveRange(query, ctx.timezone);
      const ids = await this.scopes.userIds(tx, ctx, 'dashboard.read');
      const org = ctx.organizationId;
      const now = new Date();
      const today = dayRange(now, ctx.timezone);

      const [leads] = await tx.$queryRaw<
        {
          total: number;
          created: number;
          new_unassigned: number;
          open: number;
          assigned_open: number;
          won: number;
          lost: number;
          qr: number;
        }[]
      >`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE created_at >= ${range.start} AND created_at < ${range.end})::int AS created,
          COUNT(*) FILTER (WHERE status = 'new' AND assigned_to_id IS NULL)::int AS new_unassigned,
          COUNT(*) FILTER (WHERE status NOT IN ('won', 'lost'))::int AS open,
          COUNT(*) FILTER (WHERE status NOT IN ('won', 'lost') AND assigned_to_id IS NOT NULL)::int AS assigned_open,
          COUNT(*) FILTER (WHERE status = 'won' AND won_at >= ${range.start} AND won_at < ${range.end})::int AS won,
          COUNT(*) FILTER (WHERE status = 'lost' AND updated_at >= ${range.start} AND updated_at < ${range.end})::int AS lost,
          COUNT(*) FILTER (WHERE source = 'qr' AND created_at >= ${range.start} AND created_at < ${range.end})::int AS qr
        FROM leads
        WHERE organization_id = ${org}::uuid AND deleted_at IS NULL
          AND (${ids}::uuid[] IS NULL OR assigned_to_id = ANY(${ids}::uuid[]))`;

      const [followUps] = await tx.$queryRaw<
        { pending: number; due_today: number; overdue: number; done: number }[]
      >`
        SELECT
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE status = 'pending' AND due_at >= ${today.start} AND due_at < ${today.end})::int AS due_today,
          COUNT(*) FILTER (WHERE status = 'pending' AND due_at < ${now})::int AS overdue,
          COUNT(*) FILTER (WHERE status = 'done' AND completed_at >= ${range.start} AND completed_at < ${range.end})::int AS done
        FROM follow_ups
        WHERE organization_id = ${org}::uuid AND (${ids}::uuid[] IS NULL OR assigned_to_id = ANY(${ids}::uuid[]))`;

      const [quotations] = await tx.$queryRaw<
        { sent: number; sent_value: string; accepted: number; accepted_value: string }[]
      >`
        SELECT
          COUNT(*) FILTER (WHERE sent_at >= ${range.start} AND sent_at < ${range.end})::int AS sent,
          COALESCE(SUM(grand_total) FILTER (WHERE sent_at >= ${range.start} AND sent_at < ${range.end}), 0)::numeric(14,2)::text AS sent_value,
          COUNT(*) FILTER (WHERE status = 'accepted' AND decided_at >= ${range.start} AND decided_at < ${range.end})::int AS accepted,
          COALESCE(SUM(grand_total) FILTER (WHERE status = 'accepted' AND decided_at >= ${range.start} AND decided_at < ${range.end}), 0)::numeric(14,2)::text AS accepted_value
        FROM quotations
        WHERE organization_id = ${org}::uuid AND (${ids}::uuid[] IS NULL OR owner_id = ANY(${ids}::uuid[]))`;

      const financial = this.scopes.has(ctx, 'invoice.read') ? await this.financial(tx, ctx, range) : null;

      return {
        range: { from: range.from, to: range.to },
        scope: this.scopes.scope(ctx, 'dashboard.read'),
        leads: {
          /** Every current lead in scope (not deleted). */
          total: leads.total,
          createdInRange: leads.created,
          awaitingAssignment: ids === null ? leads.new_unassigned : null,
          open: leads.open,
          /** Open leads that have an owner. */
          assignedOpen: leads.assigned_open,
          wonInRange: leads.won,
          lostInRange: leads.lost,
          qrEnquiriesInRange: leads.qr,
        },
        followUps: {
          pending: followUps.pending,
          dueToday: followUps.due_today,
          overdue: followUps.overdue,
          completedInRange: followUps.done,
        },
        quotations: {
          sentInRange: quotations.sent,
          sentValue: quotations.sent_value,
          acceptedInRange: quotations.accepted,
          acceptedValue: quotations.accepted_value,
        },
        financial,
      };
    });
  }

  private async financial(tx: Tx, ctx: AuthContext, range: { from: string; to: string }) {
    const org = ctx.organizationId;
    const today = localDate(new Date(), ctx.timezone);
    const [invoices] = await tx.$queryRaw<
      { count: number; invoiced: string; outstanding: string; overdue: string; overdue_count: number }[]
    >`
      SELECT
        COUNT(*) FILTER (WHERE invoice_date BETWEEN ${range.from}::date AND ${range.to}::date)::int AS count,
        COALESCE(SUM(grand_total) FILTER (WHERE invoice_date BETWEEN ${range.from}::date AND ${range.to}::date), 0)::numeric(14,2)::text AS invoiced,
        COALESCE(SUM(grand_total - amount_paid), 0)::numeric(14,2)::text AS outstanding,
        COALESCE(SUM(grand_total - amount_paid) FILTER (WHERE due_date < ${today}::date), 0)::numeric(14,2)::text AS overdue,
        COUNT(*) FILTER (WHERE due_date < ${today}::date AND payment_status <> 'paid')::int AS overdue_count
      FROM tax_invoices
      WHERE organization_id = ${org}::uuid AND status = 'issued'`;
    const collected = this.scopes.has(ctx, 'payment.read')
      ? (
          await tx.$queryRaw<{ collected: string }[]>`
            SELECT COALESCE(SUM(amount), 0)::numeric(14,2)::text AS collected FROM payments
            WHERE organization_id = ${org}::uuid AND status = 'received'
              AND paid_on BETWEEN ${range.from}::date AND ${range.to}::date`
        )[0].collected
      : null;
    return {
      invoicesIssuedInRange: invoices.count,
      invoicedValue: invoices.invoiced,
      collectedInRange: collected,
      outstanding: invoices.outstanding,
      overdueAmount: invoices.overdue,
      overdueInvoices: invoices.overdue_count,
    };
  }

  charts(ctx: AuthContext, query: z.infer<typeof chartsQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const ids = await this.scopes.userIds(tx, ctx, 'dashboard.read');
      const org = ctx.organizationId;
      const tz = ctx.timezone;
      const months = query.months;

      // Only rows inside the window are read (index on organization_id, created_at); months
      // without leads are filled in from the series.
      const leadsByMonth = await tx.$queryRaw<{ month: string; created: number; won: number }[]>`
        WITH bounds AS (
          SELECT date_trunc('month', now() AT TIME ZONE ${tz}) - make_interval(months => ${months - 1}::int) AS first_month
        ),
        series AS (
          SELECT to_char(b.first_month + make_interval(months => n), 'YYYY-MM') AS month
          FROM bounds b, generate_series(0, ${months - 1}::int) AS n
        ),
        counts AS (
          SELECT to_char(date_trunc('month', l.created_at AT TIME ZONE ${tz}), 'YYYY-MM') AS month,
                 COUNT(*)::int AS created,
                 COUNT(*) FILTER (WHERE l.status = 'won')::int AS won
          FROM leads l, bounds b
          WHERE l.organization_id = ${org}::uuid AND l.deleted_at IS NULL
            AND l.created_at >= (b.first_month AT TIME ZONE ${tz})
            AND (${ids}::uuid[] IS NULL OR l.assigned_to_id = ANY(${ids}::uuid[]))
          GROUP BY 1
        )
        SELECT s.month, COALESCE(c.created, 0) AS created, COALESCE(c.won, 0) AS won
        FROM series s LEFT JOIN counts c USING (month)
        ORDER BY s.month`;

      const leadsBySource = await tx.$queryRaw<{ source: string; count: number }[]>`
        SELECT source::text, COUNT(*)::int AS count FROM leads
        WHERE organization_id = ${org}::uuid AND deleted_at IS NULL
          AND created_at >= (now() - (${months} || ' months')::interval)
          AND (${ids}::uuid[] IS NULL OR assigned_to_id = ANY(${ids}::uuid[]))
        GROUP BY source ORDER BY count DESC`;

      const leadsByStatus = await tx.$queryRaw<{ status: string; count: number }[]>`
        SELECT status::text, COUNT(*)::int AS count FROM leads
        WHERE organization_id = ${org}::uuid AND deleted_at IS NULL
          AND (${ids}::uuid[] IS NULL OR assigned_to_id = ANY(${ids}::uuid[]))
        GROUP BY status ORDER BY status`;

      // Collections follow payment.read, as on the summary: a role that can read invoices but not
      // payments sees what was invoiced, never what was received.
      let revenueByMonth: { month: string; invoiced: string; collected: string | null }[] | null = null;
      if (this.scopes.has(ctx, 'invoice.read')) {
        const rows = await tx.$queryRaw<{ month: string; invoiced: string; collected: string }[]>`
          WITH bounds AS (
            SELECT (date_trunc('month', now() AT TIME ZONE ${tz}) - make_interval(months => ${months - 1}::int))::date AS first_day
          ),
          series AS (
            SELECT to_char(b.first_day + make_interval(months => n), 'YYYY-MM') AS month
            FROM bounds b, generate_series(0, ${months - 1}::int) AS n
          ),
          invoiced AS (
            SELECT to_char(t.invoice_date, 'YYYY-MM') AS month, SUM(t.grand_total) AS amount
            FROM tax_invoices t, bounds b
            WHERE t.organization_id = ${org}::uuid AND t.status = 'issued' AND t.invoice_date >= b.first_day
            GROUP BY 1
          ),
          collected AS (
            SELECT to_char(p.paid_on, 'YYYY-MM') AS month, SUM(p.amount) AS amount
            FROM payments p, bounds b
            WHERE p.organization_id = ${org}::uuid AND p.status = 'received' AND p.paid_on >= b.first_day
            GROUP BY 1
          )
          SELECT s.month,
                 COALESCE(i.amount, 0)::numeric(14,2)::text AS invoiced,
                 COALESCE(c.amount, 0)::numeric(14,2)::text AS collected
          FROM series s
          LEFT JOIN invoiced i USING (month)
          LEFT JOIN collected c USING (month)
          ORDER BY s.month`;
        const canSeePayments = this.scopes.has(ctx, 'payment.read');
        revenueByMonth = rows.map((row) => ({ ...row, collected: canSeePayments ? row.collected : null }));
      }
      return { months, leadsByMonth, leadsBySource, leadsByStatus, revenueByMonth };
    });
  }
}

@ApiTags('Dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  @RequirePermission('dashboard.read')
  @ApiOperation({
    summary: 'Key figures for the dashboard cards',
    description:
      'Sales figures follow your dashboard scope; "financial" is null unless you can read invoices.',
  })
  summary(@Ctx() ctx: AuthContext, @Query({ schema: summaryQuery }) query: z.infer<typeof summaryQuery>) {
    return this.dashboard.summary(ctx, query);
  }

  @Get('charts')
  @RequirePermission('dashboard.read')
  @ApiOperation({
    summary: 'Chart series: leads per month, by source and status; revenue and collections per month',
  })
  charts(@Ctx() ctx: AuthContext, @Query({ schema: chartsQuery }) query: z.infer<typeof chartsQuery>) {
    return this.dashboard.charts(ctx, query);
  }
}
