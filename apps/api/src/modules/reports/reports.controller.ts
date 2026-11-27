import { Controller, Get, Injectable, Param, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { localDate } from '../../common/dates';
import { forbidden } from '../../common/errors';
import type { AuthContext } from '../../common/request-context';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { ScopeService } from '../access/scope.service';
import { rangeQuery, resolveRange, type Range } from './report-range';

type Row = Record<string, string | number | null>;

interface ReportDefinition {
  title: string;
  description: string;
  /** report.read reports follow the caller's scope; report.financial reports are organisation-wide. */
  permission: 'report.read' | 'report.financial';
  columns: [key: string, label: string][];
  run: (tx: Tx, org: string, range: Range, ids: string[] | null, timezone: string) => Promise<Row[]>;
}

const REPORTS = {
  'leads-by-source': {
    title: 'Leads by source',
    description: 'Leads created in the period by source, with won and conversion rate',
    permission: 'report.read',
    columns: [
      ['source', 'Source'],
      ['leads', 'Leads'],
      ['won', 'Won'],
      ['lost', 'Lost'],
      ['conversionPercent', 'Conversion %'],
    ],
    run: (tx, org, r, ids) => tx.$queryRaw`
      SELECT source::text AS source, COUNT(*)::int AS leads,
             COUNT(*) FILTER (WHERE status = 'won')::int AS won,
             COUNT(*) FILTER (WHERE status = 'lost')::int AS lost,
             ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'won') / NULLIF(COUNT(*), 0), 1)::float AS "conversionPercent"
      FROM leads
      WHERE organization_id = ${org}::uuid AND deleted_at IS NULL AND created_at >= ${r.start} AND created_at < ${r.end}
        AND (${ids}::uuid[] IS NULL OR assigned_to_id = ANY(${ids}::uuid[]))
      GROUP BY source ORDER BY leads DESC`,
  },
  'leads-by-status': {
    title: 'Lead pipeline by status',
    description: 'Leads created in the period by current status',
    permission: 'report.read',
    columns: [
      ['status', 'Status'],
      ['leads', 'Leads'],
      ['estimatedValue', 'Estimated value'],
    ],
    run: (tx, org, r, ids) => tx.$queryRaw`
      SELECT status::text AS status, COUNT(*)::int AS leads, COALESCE(SUM(estimated_value), 0)::numeric(14,2)::text AS "estimatedValue"
      FROM leads
      WHERE organization_id = ${org}::uuid AND deleted_at IS NULL AND created_at >= ${r.start} AND created_at < ${r.end}
        AND (${ids}::uuid[] IS NULL OR assigned_to_id = ANY(${ids}::uuid[]))
      GROUP BY status ORDER BY status`,
  },
  'executive-performance': {
    title: 'Executive performance',
    description: 'Per executive: leads received, won, follow-ups done and overdue, quotations sent',
    permission: 'report.read',
    columns: [
      ['executive', 'Executive'],
      ['leadsAssigned', 'Leads assigned'],
      ['won', 'Won'],
      ['lost', 'Lost'],
      ['followUpsDone', 'Follow-ups done'],
      ['followUpsOverdue', 'Follow-ups overdue'],
      ['quotationsSent', 'Quotations sent'],
      ['quotationValue', 'Quotation value'],
    ],
    run: (tx, org, r, ids) => tx.$queryRaw`
      SELECT u.name AS executive,
        (SELECT COUNT(*) FROM lead_assignments a WHERE a.organization_id = m.organization_id AND a.user_id = u.id
           AND a.assigned_at >= ${r.start} AND a.assigned_at < ${r.end})::int AS "leadsAssigned",
        (SELECT COUNT(*) FROM leads l WHERE l.organization_id = m.organization_id AND l.assigned_to_id = u.id AND l.status = 'won'
           AND l.won_at >= ${r.start} AND l.won_at < ${r.end})::int AS won,
        (SELECT COUNT(*) FROM leads l WHERE l.organization_id = m.organization_id AND l.assigned_to_id = u.id AND l.status = 'lost'
           AND l.updated_at >= ${r.start} AND l.updated_at < ${r.end})::int AS lost,
        (SELECT COUNT(*) FROM follow_ups f WHERE f.organization_id = m.organization_id AND f.assigned_to_id = u.id AND f.status = 'done'
           AND f.completed_at >= ${r.start} AND f.completed_at < ${r.end})::int AS "followUpsDone",
        (SELECT COUNT(*) FROM follow_ups f WHERE f.organization_id = m.organization_id AND f.assigned_to_id = u.id AND f.status = 'pending'
           AND f.due_at < now())::int AS "followUpsOverdue",
        (SELECT COUNT(*) FROM quotations q WHERE q.organization_id = m.organization_id AND q.owner_id = u.id
           AND q.sent_at >= ${r.start} AND q.sent_at < ${r.end})::int AS "quotationsSent",
        (SELECT COALESCE(SUM(grand_total), 0) FROM quotations q WHERE q.organization_id = m.organization_id AND q.owner_id = u.id
           AND q.sent_at >= ${r.start} AND q.sent_at < ${r.end})::text AS "quotationValue"
      FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${org}::uuid AND (${ids}::uuid[] IS NULL OR m.user_id = ANY(${ids}::uuid[]))
        AND EXISTS (SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.role_id = mr.role_id
                    WHERE mr.membership_id = m.id AND rp.permission_key = 'lead.receive')
      ORDER BY u.name`,
  },
  'follow-up-summary': {
    title: 'Follow-up compliance',
    description: 'Per executive: pending, overdue, completed and cancelled follow-ups due in the period',
    permission: 'report.read',
    columns: [
      ['executive', 'Executive'],
      ['due', 'Due in period'],
      ['done', 'Done'],
      ['pending', 'Pending'],
      ['overdue', 'Overdue'],
      ['cancelled', 'Cancelled'],
    ],
    run: (tx, org, r, ids) => tx.$queryRaw`
      SELECT u.name AS executive, COUNT(*)::int AS due,
             COUNT(*) FILTER (WHERE f.status = 'done')::int AS done,
             COUNT(*) FILTER (WHERE f.status = 'pending')::int AS pending,
             COUNT(*) FILTER (WHERE f.status = 'pending' AND f.due_at < now())::int AS overdue,
             COUNT(*) FILTER (WHERE f.status = 'cancelled')::int AS cancelled
      FROM follow_ups f JOIN users u ON u.id = f.assigned_to_id
      WHERE f.organization_id = ${org}::uuid AND f.due_at >= ${r.start} AND f.due_at < ${r.end}
        AND (${ids}::uuid[] IS NULL OR f.assigned_to_id = ANY(${ids}::uuid[]))
      GROUP BY u.name ORDER BY u.name`,
  },
  'qr-campaign-performance': {
    title: 'QR campaign performance',
    description: 'Scans (all time), submissions and leads in the period, and leads won, per campaign',
    permission: 'report.read',
    columns: [
      ['campaign', 'Campaign'],
      ['channel', 'Channel'],
      ['scans', 'Scans (all time)'],
      ['submissions', 'Submissions'],
      ['leads', 'Leads'],
      ['won', 'Won'],
    ],
    run: (tx, org, r) => tx.$queryRaw`
      SELECT c.name AS campaign, c.channel::text AS channel,
        COALESCE((SELECT SUM(scan_count) FROM qr_codes q WHERE q.campaign_id = c.id), 0)::int AS scans,
        (SELECT COUNT(*) FROM qr_submissions s JOIN qr_codes q ON q.id = s.qr_code_id
           WHERE q.campaign_id = c.id AND s.created_at >= ${r.start} AND s.created_at < ${r.end})::int AS submissions,
        (SELECT COUNT(*) FROM leads l JOIN qr_codes q ON q.id = l.qr_code_id
           WHERE q.campaign_id = c.id AND l.deleted_at IS NULL AND l.created_at >= ${r.start} AND l.created_at < ${r.end})::int AS leads,
        (SELECT COUNT(*) FROM leads l JOIN qr_codes q ON q.id = l.qr_code_id
           WHERE q.campaign_id = c.id AND l.deleted_at IS NULL AND l.status = 'won' AND l.created_at >= ${r.start} AND l.created_at < ${r.end})::int AS won
      FROM qr_campaigns c
      WHERE c.organization_id = ${org}::uuid AND c.deleted_at IS NULL
      ORDER BY c.name`,
  },
  'quotation-conversion': {
    title: 'Quotation conversion',
    description: 'Quotations dated in the period by status, with values',
    permission: 'report.read',
    columns: [
      ['status', 'Status'],
      ['quotations', 'Quotations'],
      ['value', 'Value'],
    ],
    run: (tx, org, r, ids) => tx.$queryRaw`
      SELECT status::text AS status, COUNT(*)::int AS quotations, COALESCE(SUM(grand_total), 0)::numeric(14,2)::text AS value
      FROM quotations
      WHERE organization_id = ${org}::uuid AND quotation_date BETWEEN ${r.from}::date AND ${r.to}::date
        AND (${ids}::uuid[] IS NULL OR owner_id = ANY(${ids}::uuid[]))
      GROUP BY status ORDER BY status`,
  },
  'lead-transfers': {
    title: 'Lead transfers',
    description: 'Every transfer in the period with its reason',
    permission: 'report.read',
    columns: [
      ['date', 'Date'],
      ['leadNumber', 'Lead'],
      ['fromUser', 'From'],
      ['toUser', 'To'],
      ['transferredBy', 'By'],
      ['reason', 'Reason'],
    ],
    run: (tx, org, r, ids, tz) => tx.$queryRaw`
      SELECT to_char(t.created_at AT TIME ZONE ${tz}, 'YYYY-MM-DD HH24:MI') AS date, l.lead_number AS "leadNumber",
             fu.name AS "fromUser", tu.name AS "toUser", bu.name AS "transferredBy", t.reason
      FROM lead_transfers t
      JOIN leads l ON l.id = t.lead_id
      LEFT JOIN users fu ON fu.id = t.from_user_id
      JOIN users tu ON tu.id = t.to_user_id
      JOIN users bu ON bu.id = t.transferred_by_id
      WHERE t.organization_id = ${org}::uuid AND t.created_at >= ${r.start} AND t.created_at < ${r.end}
        AND (${ids}::uuid[] IS NULL OR t.from_user_id = ANY(${ids}::uuid[]) OR t.to_user_id = ANY(${ids}::uuid[]))
      ORDER BY t.created_at`,
  },
  'sales-register': {
    title: 'Sales register (GSTR-1 style)',
    description: 'Issued and cancelled tax invoices dated in the period',
    permission: 'report.financial',
    columns: [
      ['invoiceNumber', 'Invoice'],
      ['invoiceDate', 'Date'],
      ['customer', 'Customer'],
      ['gstin', 'GSTIN'],
      ['placeOfSupply', 'Place of supply'],
      ['taxableValue', 'Taxable value'],
      ['cgst', 'CGST'],
      ['sgst', 'SGST'],
      ['igst', 'IGST'],
      ['cess', 'Cess'],
      ['total', 'Invoice value'],
      ['status', 'Status'],
    ],
    run: (tx, org, r) => tx.$queryRaw`
      SELECT t.invoice_number AS "invoiceNumber", to_char(t.invoice_date, 'YYYY-MM-DD') AS "invoiceDate", c.name AS customer,
             t.customer_gstin AS gstin, t.place_of_supply_state AS "placeOfSupply",
             t.taxable_total::text AS "taxableValue", t.cgst_total::text AS cgst, t.sgst_total::text AS sgst,
             t.igst_total::text AS igst, t.cess_total::text AS cess, t.grand_total::text AS total, t.status::text AS status
      FROM tax_invoices t JOIN customers c ON c.id = t.customer_id
      WHERE t.organization_id = ${org}::uuid AND t.status <> 'draft' AND t.invoice_date BETWEEN ${r.from}::date AND ${r.to}::date
      ORDER BY t.invoice_date, t.invoice_number`,
  },
  'gst-summary': {
    title: 'GST summary by rate',
    description: 'Taxable value and tax per GST rate for issued invoices, split B2B (with GSTIN) and B2C',
    permission: 'report.financial',
    columns: [
      ['category', 'B2B / B2C'],
      ['gstRate', 'GST rate %'],
      ['taxableValue', 'Taxable value'],
      ['cgst', 'CGST'],
      ['sgst', 'SGST'],
      ['igst', 'IGST'],
      ['cess', 'Cess'],
    ],
    run: (tx, org, r) => tx.$queryRaw`
      SELECT CASE WHEN t.customer_gstin IS NULL THEN 'B2C' ELSE 'B2B' END AS category, i.gst_rate::text AS "gstRate",
             SUM(i.taxable_value)::text AS "taxableValue", SUM(i.cgst)::text AS cgst, SUM(i.sgst)::text AS sgst,
             SUM(i.igst)::text AS igst, SUM(i.cess)::text AS cess
      FROM tax_invoice_items i JOIN tax_invoices t ON t.id = i.tax_invoice_id
      WHERE t.organization_id = ${org}::uuid AND t.status = 'issued' AND i.item_type <> 'optional'
        AND t.invoice_date BETWEEN ${r.from}::date AND ${r.to}::date
      GROUP BY 1, i.gst_rate ORDER BY 1, i.gst_rate`,
  },
  'hsn-summary': {
    title: 'HSN / SAC summary',
    description: 'Quantity, taxable value and tax per HSN code for issued invoices',
    permission: 'report.financial',
    columns: [
      ['hsnCode', 'HSN/SAC'],
      ['description', 'Description'],
      ['unit', 'Unit'],
      ['quantity', 'Quantity'],
      ['taxableValue', 'Taxable value'],
      ['tax', 'Total tax'],
    ],
    run: (tx, org, r) => tx.$queryRaw`
      SELECT COALESCE(i.hsn_code, '-') AS "hsnCode", MIN(i.description) AS description, i.unit,
             SUM(i.quantity)::text AS quantity, SUM(i.taxable_value)::text AS "taxableValue",
             SUM(i.cgst + i.sgst + i.igst + i.cess)::text AS tax
      FROM tax_invoice_items i JOIN tax_invoices t ON t.id = i.tax_invoice_id
      WHERE t.organization_id = ${org}::uuid AND t.status = 'issued' AND i.item_type <> 'optional'
        AND t.invoice_date BETWEEN ${r.from}::date AND ${r.to}::date
      GROUP BY i.hsn_code, i.unit ORDER BY 1`,
  },
  'payment-collection': {
    title: 'Payment collection',
    description: 'Payments received in the period by method',
    permission: 'report.financial',
    columns: [
      ['method', 'Method'],
      ['payments', 'Payments'],
      ['amount', 'Amount'],
    ],
    run: (tx, org, r) => tx.$queryRaw`
      SELECT method::text AS method, COUNT(*)::int AS payments, SUM(amount)::text AS amount
      FROM payments
      WHERE organization_id = ${org}::uuid AND status = 'received' AND paid_on BETWEEN ${r.from}::date AND ${r.to}::date
      GROUP BY method ORDER BY SUM(amount) DESC`,
  },
  'outstanding-invoices': {
    title: 'Outstanding invoices and ageing',
    description: 'Unpaid and partly paid issued invoices as of the end date, with days overdue',
    permission: 'report.financial',
    columns: [
      ['invoiceNumber', 'Invoice'],
      ['invoiceDate', 'Date'],
      ['dueDate', 'Due'],
      ['customer', 'Customer'],
      ['total', 'Invoice value'],
      ['paid', 'Paid'],
      ['balance', 'Balance'],
      ['daysOverdue', 'Days overdue'],
      ['bucket', 'Ageing bucket'],
    ],
    run: (tx, org, r) => tx.$queryRaw`
      SELECT t.invoice_number AS "invoiceNumber", to_char(t.invoice_date, 'YYYY-MM-DD') AS "invoiceDate",
             to_char(t.due_date, 'YYYY-MM-DD') AS "dueDate", c.name AS customer, t.grand_total::text AS total,
             t.amount_paid::text AS paid, (t.grand_total - t.amount_paid)::text AS balance,
             GREATEST(${r.to}::date - t.due_date, 0)::int AS "daysOverdue",
             CASE WHEN t.due_date >= ${r.to}::date THEN 'Not due'
                  WHEN ${r.to}::date - t.due_date <= 30 THEN '1-30'
                  WHEN ${r.to}::date - t.due_date <= 60 THEN '31-60'
                  WHEN ${r.to}::date - t.due_date <= 90 THEN '61-90'
                  ELSE '90+' END AS bucket
      FROM tax_invoices t JOIN customers c ON c.id = t.customer_id
      WHERE t.organization_id = ${org}::uuid AND t.status = 'issued' AND t.payment_status <> 'paid' AND t.invoice_date <= ${r.to}::date
      ORDER BY t.due_date`,
  },
  'product-sales': {
    title: 'Product sales',
    description: 'Quantity and taxable value sold per product on issued invoices',
    permission: 'report.financial',
    columns: [
      ['product', 'Product'],
      ['sku', 'SKU'],
      ['quantity', 'Quantity'],
      ['taxableValue', 'Taxable value'],
      ['invoices', 'Invoices'],
    ],
    run: (tx, org, r) => tx.$queryRaw`
      SELECT COALESCE(p.name, MIN(i.description)) AS product, p.sku, SUM(i.quantity)::text AS quantity,
             SUM(i.taxable_value)::text AS "taxableValue", COUNT(DISTINCT t.id)::int AS invoices
      FROM tax_invoice_items i JOIN tax_invoices t ON t.id = i.tax_invoice_id
      LEFT JOIN products p ON p.id = i.product_id
      WHERE t.organization_id = ${org}::uuid AND t.status = 'issued' AND i.item_type = 'product'
        AND t.invoice_date BETWEEN ${r.from}::date AND ${r.to}::date
      GROUP BY p.id, p.name, p.sku ORDER BY SUM(i.taxable_value) DESC`,
  },
} satisfies Record<string, ReportDefinition>;

export type ReportType = keyof typeof REPORTS;
const REPORT_TYPES = Object.keys(REPORTS) as [ReportType, ...ReportType[]];

const typeParam = z.object({ type: z.enum(REPORT_TYPES) });
const reportQuery = z.object({ ...rangeQuery, format: z.enum(['json', 'csv']).default('json') });

function csvCell(value: string | number | null): string {
  const text = value === null || value === undefined ? '' : String(value);
  // Neutralise spreadsheet formulas (CSV injection) and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: TenantDb,
    private readonly scopes: ScopeService,
  ) {}

  catalogue(ctx: AuthContext) {
    return Object.entries(REPORTS)
      .filter(([, report]) => this.scopes.has(ctx, report.permission))
      .map(([type, report]) => ({
        type,
        title: report.title,
        description: report.description,
        permission: report.permission,
      }));
  }

  run(ctx: AuthContext, type: ReportType, query: { from?: string; to?: string }) {
    const report: ReportDefinition = REPORTS[type];
    this.scopes.require(ctx, report.permission);
    const range = resolveRange(query, ctx.timezone);
    return this.db.run(
      ctx.organizationId,
      async (tx) => {
        const ids =
          report.permission === 'report.read' ? await this.scopes.userIds(tx, ctx, 'report.read') : null;
        const rows = await report.run(tx, ctx.organizationId, range, ids, ctx.timezone);
        return {
          type,
          title: report.title,
          from: range.from,
          to: range.to,
          generatedAt: new Date().toISOString(),
          scope: report.permission === 'report.read' ? this.scopes.scope(ctx, 'report.read') : 'org',
          columns: report.columns.map(([key, label]) => ({ key, label })),
          rows,
        };
      },
      { timeoutMs: 60_000 },
    );
  }

  toCsv(result: Awaited<ReturnType<ReportsService['run']>>): string {
    const header = result.columns.map((c) => csvCell(c.label)).join(',');
    const lines = result.rows.map((row) => result.columns.map((c) => csvCell(row[c.key] ?? null)).join(','));
    // Byte-order mark so Excel opens the UTF-8 file correctly.
    return `${String.fromCharCode(0xfeff)}${[header, ...lines].join('\r\n')}\r\n`;
  }
}

@ApiTags('Reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @RequirePermission('report.read')
  @ApiOperation({ summary: 'Reports available to you' })
  list(@Ctx() ctx: AuthContext) {
    return this.reports.catalogue(ctx);
  }

  @Get(':type')
  @RequirePermission('report.read')
  @ApiProduces('application/json', 'text/csv')
  @ApiOperation({
    summary: 'Run a report for a date range (JSON, or CSV with report.export)',
    description: `Types: ${REPORT_TYPES.join(', ')}. Financial reports need report.financial.`,
  })
  async run(
    @Ctx() ctx: AuthContext,
    @Param({ schema: typeParam }) params: z.infer<typeof typeParam>,
    @Query({ schema: reportQuery }) query: z.infer<typeof reportQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv' && !ctx.permissions.has('report.export')) {
      throw forbidden('Requires the report.export permission');
    }
    const result = await this.reports.run(ctx, params.type, query);
    if (query.format === 'json') {
      return result;
    }
    res
      .type('text/csv; charset=utf-8')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="${params.type}-${result.from}-to-${result.to}-${localDate(new Date(), ctx.timezone)}.csv"`,
      );
    return this.reports.toCsv(result);
  }
}
