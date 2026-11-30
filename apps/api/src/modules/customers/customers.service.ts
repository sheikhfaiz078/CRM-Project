import { Injectable } from '@nestjs/common';
import type { Prisma } from '@crm/db';
import { z } from 'zod';
import { csvCell } from '../../common/csv';
import { displayDateTime, localDate } from '../../common/dates';
import { stateLabel } from '../../common/gst-reference';
import { conflict, notFound, unprocessable } from '../../common/errors';
import { gstin, gstinParts, pan, phoneE164 } from '../../common/india';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { email, optionalText, stateCode, text } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { ScopeService } from '../access/scope.service';
import { AuditService } from '../core/audit.service';
import { formatDocumentNumber, NumberingService } from '../core/numbering';
import { ImportFileError, importCustomersBody, parseCustomerCsv } from './customer-import';

export const contactBody = z.object({
  name: text(120),
  designation: optionalText(100),
  mobile: phoneE164.nullish(),
  email: email.nullish(),
  isPrimary: z.boolean().default(false),
});
export const addressBody = z.object({
  type: z.enum(['billing', 'shipping']),
  line1: text(200),
  line2: optionalText(200),
  city: text(100),
  stateCode,
  pincode: z
    .string()
    .regex(/^\d{6}$/, 'must be a 6-digit PIN code')
    .nullish(),
  country: z.string().length(2).toUpperCase().default('IN'),
  isDefault: z.boolean().default(false),
});
const customerFields = {
  name: text(200),
  companyName: optionalText(200),
  customerType: z.enum(['b2b', 'b2c', 'dealer', 'institution', 'government']).default('b2b'),
  mobile: phoneE164.nullish(),
  whatsapp: phoneE164.nullish(),
  email: email.nullish(),
  gstin: gstin.nullish(),
  pan: pan.nullish(),
  stateCode: stateCode.nullish(),
  country: z.string().length(2).toUpperCase().default('IN'),
  notes: optionalText(2000),
};
export const createCustomerBody = z.object({
  ...customerFields,
  contacts: z.array(contactBody).max(20).optional(),
  addresses: z.array(addressBody).max(20).optional(),
  allowDuplicate: z
    .boolean()
    .default(false)
    .describe('Create even if the mobile, e-mail or GSTIN already exists'),
});
export const updateCustomerBody = z
  .object(customerFields)
  .partial()
  .extend({
    allowDuplicate: z
      .boolean()
      .default(false)
      .describe('Save even if another customer has the same mobile, e-mail or GSTIN'),
  });
export const listCustomersQuery = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().describe('Search name, company, mobile, e-mail, GSTIN or number'),
  customerType: z.enum(['b2b', 'b2c', 'dealer', 'institution', 'government']).optional(),
  stateCode: stateCode.optional(),
  status: z
    .enum(['active', 'inactive', 'all'])
    .default('all')
    .describe('Inactive customers are kept on record but cannot start new documents'),
  sort: sortParam(['name', 'customerNumber', 'createdAt', 'updatedAt'], 'name'),
});

/** Per-customer totals on the list; null where the member may not see that information. */
export interface CustomerTotals {
  quotations: number | null;
  invoices: number | null;
  outstanding: string | null;
}

type CustomerFields = Partial<z.infer<typeof updateCustomerBody>>;

/** GSTIN wins: it fixes the state code and PAN. */
function normaliseTaxIds<T extends CustomerFields>(body: T): T {
  if (!body.gstin) {
    return body;
  }
  const parts = gstinParts(body.gstin);
  if (body.stateCode && body.stateCode !== parts.stateCode) {
    throw unprocessable('GSTIN_STATE_MISMATCH', `The GSTIN belongs to state ${parts.stateCode}`);
  }
  if (body.pan && body.pan !== parts.pan) {
    throw unprocessable('GSTIN_PAN_MISMATCH', 'The PAN does not match the GSTIN');
  }
  return { ...body, stateCode: parts.stateCode, pan: parts.pan };
}

function toColumns(body: CustomerFields) {
  const { mobile, whatsapp, ...rest } = body;
  return {
    ...rest,
    ...(mobile !== undefined ? { mobileE164: mobile } : {}),
    ...(whatsapp !== undefined ? { whatsappE164: whatsapp } : {}),
  };
}

const detailInclude = {
  contacts: { orderBy: [{ isPrimary: 'desc' as const }, { name: 'asc' as const }] },
  addresses: { orderBy: [{ type: 'asc' as const }, { isDefault: 'desc' as const }] },
};

@Injectable()
export class CustomersService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly numbering: NumberingService,
    private readonly scopes: ScopeService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listCustomersQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where = this.listWhere(ctx, query);
      const [rows, total] = await Promise.all([
        tx.customer.findMany({
          where,
          orderBy: toOrderBy(query.sort),
          ...pageArgs(query),
          // Billing city for the list (default billing address first).
          include: {
            addresses: {
              where: { type: 'billing' },
              orderBy: { isDefault: 'desc' },
              take: 1,
              select: { city: true, stateCode: true },
            },
          },
        }),
        tx.customer.count({ where }),
      ]);
      const totals = await this.totalsFor(
        tx,
        ctx,
        rows.map((row) => row.id),
      );
      return toPage(
        rows.map((row) => ({ ...row, totals: totals.get(row.id) })),
        total,
        query,
      );
    });
  }

  /**
   * Quotations, issued invoices and the unpaid balance per customer. Quotation counts follow the
   * member's quotation scope; invoice figures need invoice.read.
   */
  private async totalsFor(tx: Tx, ctx: AuthContext, ids: string[]): Promise<Map<string, CustomerTotals>> {
    const totals = new Map<string, CustomerTotals>(
      ids.map((id) => [id, { quotations: null, invoices: null, outstanding: null }]),
    );
    if (ids.length === 0) return totals;
    const org = ctx.organizationId;
    if (this.scopes.has(ctx, 'quotation.read')) {
      const owners = await this.scopes.userIds(tx, ctx, 'quotation.read');
      const rows = await tx.$queryRaw<{ customer_id: string; count: number }[]>`
        SELECT customer_id, COUNT(*)::int AS count FROM quotations
        WHERE organization_id = ${org}::uuid AND customer_id = ANY(${ids}::uuid[])
          AND (${owners}::uuid[] IS NULL OR owner_id = ANY(${owners}::uuid[]))
        GROUP BY customer_id`;
      for (const id of ids) totals.get(id)!.quotations = 0;
      for (const row of rows) totals.get(row.customer_id)!.quotations = row.count;
    }
    if (this.scopes.has(ctx, 'invoice.read')) {
      const rows = await tx.$queryRaw<{ customer_id: string; count: number; outstanding: string }[]>`
        SELECT customer_id, COUNT(*)::int AS count,
               COALESCE(SUM(grand_total - amount_paid), 0)::numeric(14,2)::text AS outstanding
        FROM tax_invoices
        WHERE organization_id = ${org}::uuid AND status = 'issued' AND customer_id = ANY(${ids}::uuid[])
        GROUP BY customer_id`;
      for (const id of ids) Object.assign(totals.get(id)!, { invoices: 0, outstanding: '0.00' });
      for (const row of rows)
        Object.assign(totals.get(row.customer_id)!, { invoices: row.count, outstanding: row.outstanding });
    }
    return totals;
  }

  private listWhere(ctx: AuthContext, query: z.infer<typeof listCustomersQuery>): Prisma.CustomerWhereInput {
    return {
      organizationId: ctx.organizationId,
      deletedAt: null,
      customerType: query.customerType,
      stateCode: query.stateCode,
      ...(query.status === 'all' ? {} : { isActive: query.status === 'active' }),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { companyName: { contains: query.q, mode: 'insensitive' } },
              { email: { contains: query.q, mode: 'insensitive' } },
              { mobileE164: { contains: query.q.replace(/\D/g, '') || query.q } },
              { gstin: { startsWith: query.q.toUpperCase() } },
              { customerNumber: { contains: query.q.toUpperCase() } },
            ],
          }
        : {}),
    };
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, (tx) => this.find(tx, ctx, id, true));
  }

  create(ctx: AuthContext, input: z.infer<typeof createCustomerBody>) {
    const { contacts, addresses, allowDuplicate, ...fields } = input;
    const body = normaliseTaxIds(fields);
    return this.db.run(ctx.organizationId, async (tx) => {
      if (!allowDuplicate) {
        await this.assertNotDuplicate(tx, ctx, body);
      }
      const customer = await this.createInTx(tx, ctx, body, contacts ?? [], addresses ?? []);
      await this.audit.record(tx, ctx, {
        action: 'customer.created',
        entityType: 'customer',
        entityId: customer.id,
        after: customer,
      });
      return customer;
    });
  }

  /** Also used when converting a lead into a customer. */
  async createInTx(
    tx: Tx,
    ctx: AuthContext,
    body: CustomerFields & { name: string },
    contacts: z.infer<typeof contactBody>[] = [],
    addresses: z.infer<typeof addressBody>[] = [],
  ) {
    const value = await this.numbering.next(tx, ctx.organizationId, 'customer', 'all');
    return tx.customer.create({
      data: {
        ...toColumns(body),
        name: body.name,
        organizationId: ctx.organizationId,
        customerNumber: formatDocumentNumber('CUS', 'all', value),
        createdById: ctx.userId,
        contacts: contacts.length
          ? {
              create: this.onePrimary(contacts).map((c) => ({
                ...this.contactColumns(c),
                organizationId: ctx.organizationId,
              })),
            }
          : undefined,
        addresses: addresses.length
          ? {
              create: this.oneDefaultPerType(addresses).map((a) => ({
                ...a,
                organizationId: ctx.organizationId,
              })),
            }
          : undefined,
      },
      include: detailInclude,
    });
  }

  update(ctx: AuthContext, id: string, input: z.infer<typeof updateCustomerBody>) {
    const { allowDuplicate, ...fields } = input;
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, false);
      const body = normaliseTaxIds({
        ...fields,
        gstin: fields.gstin === undefined ? before.gstin : fields.gstin,
      });
      if (!allowDuplicate) {
        // Only values that change are checked, so an existing (allowed) duplicate does not block edits.
        await this.assertNotDuplicate(
          tx,
          ctx,
          {
            mobile: fields.mobile && fields.mobile !== before.mobileE164 ? fields.mobile : undefined,
            email: fields.email && fields.email !== before.email ? fields.email : undefined,
            gstin: body.gstin && body.gstin !== before.gstin ? body.gstin : undefined,
          },
          id,
        );
      }
      const after = await tx.customer.update({
        where: { id },
        data: toColumns(body),
        include: detailInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'customer.updated',
        entityType: 'customer',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, false);
      const openInvoices = await tx.taxInvoice.count({
        where: { customerId: id, status: 'issued', paymentStatus: { not: 'paid' } },
      });
      if (openInvoices > 0) {
        throw conflict('CUSTOMER_HAS_OPEN_INVOICES', 'This customer has unpaid invoices');
      }
      await tx.customer.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, ctx, {
        action: 'customer.deleted',
        entityType: 'customer',
        entityId: id,
        before,
      });
    });
  }

  /** Deactivates or reactivates a customer. History and issued documents are untouched. */
  setActive(ctx: AuthContext, id: string, isActive: boolean) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, false);
      if (before.isActive === isActive) {
        throw unprocessable(
          'STATUS_UNCHANGED',
          isActive ? 'The customer is already active' : 'The customer is already inactive',
        );
      }
      const after = await tx.customer.update({ where: { id }, data: { isActive }, include: detailInclude });
      await this.audit.record(tx, ctx, {
        action: isActive ? 'customer.activated' : 'customer.deactivated',
        entityType: 'customer',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  /** CSV of the customers matching the list filters (paging ignored, up to 10,000). Audited. */
  export(ctx: AuthContext, query: z.infer<typeof listCustomersQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const rows = await tx.customer.findMany({
        where: this.listWhere(ctx, query),
        orderBy: toOrderBy(query.sort),
        take: 10_000,
        include: {
          contacts: { where: { isPrimary: true }, take: 1 },
          addresses: { where: { type: 'billing' }, orderBy: { isDefault: 'desc' }, take: 1 },
        },
      });
      const columns = [
        'Customer ID',
        'Name',
        'Company',
        'Type',
        'Contact person',
        'Mobile',
        'WhatsApp',
        'E-mail',
        'GSTIN',
        'PAN',
        'Address',
        'City',
        'State',
        'PIN code',
        'Country',
        'Status',
        'Created',
      ];
      const lines = rows.map((c) => {
        const address = c.addresses[0];
        return [
          c.customerNumber,
          c.name,
          c.companyName,
          c.customerType,
          c.contacts[0]?.name,
          c.mobileE164,
          c.whatsappE164,
          c.email,
          c.gstin,
          c.pan,
          address ? [address.line1, address.line2].filter(Boolean).join(', ') : null,
          address?.city,
          stateLabel(address?.stateCode ?? c.stateCode),
          address?.pincode,
          c.country,
          c.isActive ? 'Active' : 'Inactive',
          localDate(c.createdAt, ctx.timezone),
        ]
          .map(csvCell)
          .join(',');
      });
      await this.audit.record(tx, ctx, {
        action: 'customer.exported',
        entityType: 'customer',
        after: { count: rows.length, filters: { ...query, page: undefined, pageSize: undefined } },
      });
      // Byte-order mark so Excel opens the UTF-8 file correctly.
      return `${String.fromCharCode(0xfeff)}${[columns.join(','), ...lines].join('\r\n')}\r\n`;
    });
  }

  /**
   * Imports customers from CSV. "preview" validates every row (format, GSTIN/state/PAN agreement,
   * duplicates inside the file and against existing customers) and saves nothing; "import" saves
   * the valid rows in one transaction and reports the rest. Nothing is ever overwritten.
   */
  importCsv(ctx: AuthContext, body: z.infer<typeof importCustomersBody>) {
    let parsed: ReturnType<typeof parseCustomerCsv>;
    try {
      parsed = parseCustomerCsv(body.csv);
    } catch (error) {
      if (error instanceof ImportFileError) {
        throw unprocessable('IMPORT_FILE_INVALID', error.message);
      }
      throw error;
    }
    return this.db.run(
      ctx.organizationId,
      async (tx) => {
        const candidates = parsed.rows.filter((row) => row.data);
        const values = (key: 'mobile' | 'email' | 'gstin') =>
          candidates.map((row) => row.data?.[key]).filter((value): value is string => Boolean(value));
        const existing = await tx.customer.findMany({
          where: {
            organizationId: ctx.organizationId,
            deletedAt: null,
            OR: [
              { mobileE164: { in: values('mobile') } },
              { email: { in: values('email') } },
              { gstin: { in: values('gstin') } },
            ],
          },
          select: { customerNumber: true, mobileE164: true, email: true, gstin: true },
        });
        const match = (key: 'mobileE164' | 'email' | 'gstin', value?: string | null) =>
          value ? existing.find((customer) => customer[key] === value) : undefined;

        const results: {
          line: number;
          name: string;
          status: 'valid' | 'invalid' | 'duplicate' | 'imported';
          messages: string[];
          customerNumber?: string;
        }[] = [];
        let imported = 0;
        for (const row of parsed.rows) {
          if (!row.data) {
            const duplicate = row.errors.some((message) => message.includes('same as line'));
            results.push({
              line: row.line,
              name: row.name,
              status: duplicate ? 'duplicate' : 'invalid',
              messages: row.errors,
            });
            continue;
          }
          const data = row.data;
          const clash =
            match('gstin', data.gstin) ?? match('mobileE164', data.mobile) ?? match('email', data.email);
          if (clash) {
            results.push({
              line: row.line,
              name: row.name,
              status: 'duplicate',
              messages: [`already exists as ${clash.customerNumber}`],
            });
            continue;
          }
          if (body.mode === 'preview') {
            results.push({ line: row.line, name: row.name, status: 'valid', messages: [] });
            continue;
          }
          const fields = normaliseTaxIds({
            name: data.name,
            companyName: data.companyName ?? null,
            customerType: data.customerType,
            mobile: data.mobile ?? null,
            whatsapp: data.whatsapp ?? null,
            email: data.email ?? null,
            gstin: data.gstin ?? null,
            pan: data.pan ?? null,
            stateCode: data.state ?? null,
            country: 'IN',
            notes: data.notes ?? null,
          });
          const customer = await this.createInTx(
            tx,
            ctx,
            fields,
            data.contactPerson
              ? [
                  {
                    name: data.contactPerson,
                    designation: null,
                    mobile: data.mobile ?? null,
                    email: data.email ?? null,
                    isPrimary: true,
                  },
                ]
              : [],
            data.addressLine1 && data.city && fields.stateCode
              ? [
                  {
                    type: 'billing',
                    line1: data.addressLine1,
                    line2: data.addressLine2 ?? null,
                    city: data.city,
                    stateCode: fields.stateCode,
                    pincode: data.pincode ?? null,
                    country: 'IN',
                    isDefault: true,
                  },
                ]
              : [],
          );
          imported += 1;
          results.push({
            line: row.line,
            name: row.name,
            status: 'imported',
            messages: [],
            customerNumber: customer.customerNumber,
          });
        }
        if (body.mode === 'import' && imported > 0) {
          await this.audit.record(tx, ctx, {
            action: 'customer.imported',
            entityType: 'customer',
            after: { imported, rows: parsed.rows.length },
          });
        }
        const count = (status: string) => results.filter((result) => result.status === status).length;
        return {
          mode: body.mode,
          total: results.length,
          valid: body.mode === 'preview' ? count('valid') : imported,
          imported,
          invalid: count('invalid'),
          duplicates: count('duplicate'),
          unknownColumns: parsed.unknownColumns,
          rows: results,
        };
      },
      { timeoutMs: 120_000 },
    );
  }

  // ── Contacts ──────────────────────────────────────────────────────────────

  addContact(ctx: AuthContext, customerId: string, body: z.infer<typeof contactBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.find(tx, ctx, customerId, false);
      if (body.isPrimary) {
        await tx.customerContact.updateMany({ where: { customerId }, data: { isPrimary: false } });
      }
      const contact = await tx.customerContact.create({
        data: { ...this.contactColumns(body), customerId, organizationId: ctx.organizationId },
      });
      await this.audit.record(tx, ctx, {
        action: 'customer.contact_added',
        entityType: 'customer',
        entityId: customerId,
        after: contact,
      });
      return contact;
    });
  }

  updateContact(
    ctx: AuthContext,
    customerId: string,
    contactId: string,
    body: Partial<z.infer<typeof contactBody>>,
  ) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findChild(tx, ctx, 'contact', customerId, contactId);
      if (body.isPrimary) {
        await tx.customerContact.updateMany({
          where: { customerId, id: { not: contactId } },
          data: { isPrimary: false },
        });
      }
      const after = await tx.customerContact.update({
        where: { id: contactId },
        data: this.contactColumns(body),
      });
      await this.audit.record(tx, ctx, {
        action: 'customer.contact_updated',
        entityType: 'customer',
        entityId: customerId,
        before,
        after,
      });
      return after;
    });
  }

  removeContact(ctx: AuthContext, customerId: string, contactId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findChild(tx, ctx, 'contact', customerId, contactId);
      await tx.customerContact.delete({ where: { id: contactId } });
      await this.audit.record(tx, ctx, {
        action: 'customer.contact_removed',
        entityType: 'customer',
        entityId: customerId,
        before,
      });
    });
  }

  // ── Addresses ─────────────────────────────────────────────────────────────

  addAddress(ctx: AuthContext, customerId: string, body: z.infer<typeof addressBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.find(tx, ctx, customerId, false);
      const isFirst = (await tx.customerAddress.count({ where: { customerId, type: body.type } })) === 0;
      if (body.isDefault) {
        await tx.customerAddress.updateMany({
          where: { customerId, type: body.type },
          data: { isDefault: false },
        });
      }
      const address = await tx.customerAddress.create({
        data: {
          ...body,
          isDefault: body.isDefault || isFirst,
          customerId,
          organizationId: ctx.organizationId,
        },
      });
      await this.audit.record(tx, ctx, {
        action: 'customer.address_added',
        entityType: 'customer',
        entityId: customerId,
        after: address,
      });
      return address;
    });
  }

  updateAddress(
    ctx: AuthContext,
    customerId: string,
    addressId: string,
    body: Partial<z.infer<typeof addressBody>>,
  ) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findChild(tx, ctx, 'address', customerId, addressId);
      if (body.isDefault) {
        await tx.customerAddress.updateMany({
          where: {
            customerId,
            type: body.type ?? (before as { type: 'billing' | 'shipping' }).type,
            id: { not: addressId },
          },
          data: { isDefault: false },
        });
      }
      const after = await tx.customerAddress.update({ where: { id: addressId }, data: body });
      await this.audit.record(tx, ctx, {
        action: 'customer.address_updated',
        entityType: 'customer',
        entityId: customerId,
        before,
        after,
      });
      return after;
    });
  }

  removeAddress(ctx: AuthContext, customerId: string, addressId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findChild(tx, ctx, 'address', customerId, addressId);
      await tx.customerAddress.delete({ where: { id: addressId } });
      await this.audit.record(tx, ctx, {
        action: 'customer.address_removed',
        entityType: 'customer',
        entityId: customerId,
        before,
      });
    });
  }

  // ── 360° timeline ─────────────────────────────────────────────────────────

  timeline(ctx: AuthContext, customerId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.find(tx, ctx, customerId, false);
      const where = { organizationId: ctx.organizationId, customerId };
      const [leads, followUps, quotations, proformas, invoices, payments, emails] = await Promise.all([
        tx.lead.findMany({
          where: { ...where, deletedAt: null },
          select: { id: true, leadNumber: true, status: true, createdAt: true },
        }),
        tx.followUp.findMany({
          where,
          select: { id: true, dueAt: true, status: true, channel: true, remarks: true, createdAt: true },
        }),
        tx.quotation.findMany({
          where,
          select: {
            id: true,
            quotationNumber: true,
            revision: true,
            status: true,
            grandTotal: true,
            createdAt: true,
          },
        }),
        tx.proformaInvoice.findMany({
          where,
          select: { id: true, proformaNumber: true, status: true, grandTotal: true, createdAt: true },
        }),
        tx.taxInvoice.findMany({
          where,
          select: {
            id: true,
            invoiceNumber: true,
            status: true,
            grandTotal: true,
            paymentStatus: true,
            createdAt: true,
            issuedAt: true,
          },
        }),
        tx.payment.findMany({
          where,
          select: {
            id: true,
            receiptNumber: true,
            amount: true,
            method: true,
            status: true,
            paidOn: true,
            createdAt: true,
          },
        }),
        tx.emailLog.findMany({
          where: { organizationId: ctx.organizationId, entityType: 'customer', entityId: customerId },
          select: { id: true, subject: true, status: true, createdAt: true },
        }),
      ]);
      const events = [
        ...leads.map((l) => ({
          type: 'lead',
          id: l.id,
          at: l.createdAt,
          title: `Lead ${l.leadNumber}`,
          status: l.status,
        })),
        ...followUps.map((f) => ({
          type: 'follow_up',
          id: f.id,
          at: f.createdAt,
          title: `Follow-up (${f.channel}) due ${displayDateTime(f.dueAt, ctx.timezone)}`,
          status: f.status,
        })),
        ...quotations.map((q) => ({
          type: 'quotation',
          id: q.id,
          at: q.createdAt,
          title: `Quotation ${q.quotationNumber}${q.revision ? ` R${q.revision}` : ''}`,
          status: q.status,
          amount: q.grandTotal,
        })),
        ...proformas.map((p) => ({
          type: 'proforma_invoice',
          id: p.id,
          at: p.createdAt,
          title: `Proforma ${p.proformaNumber ?? '(draft)'}`,
          status: p.status,
          amount: p.grandTotal,
        })),
        ...invoices.map((i) => ({
          type: 'tax_invoice',
          id: i.id,
          at: i.issuedAt ?? i.createdAt,
          title: `Tax invoice ${i.invoiceNumber ?? '(draft)'}`,
          status: `${i.status}/${i.paymentStatus}`,
          amount: i.grandTotal,
        })),
        ...payments.map((p) => ({
          type: 'payment',
          id: p.id,
          at: p.createdAt,
          title: `Payment ${p.receiptNumber} (${p.method})`,
          status: p.status,
          amount: p.amount,
        })),
        ...emails.map((e) => ({
          type: 'email',
          id: e.id,
          at: e.createdAt,
          title: e.subject,
          status: e.status,
        })),
      ];
      return events.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 200);
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  async find(tx: Tx, ctx: AuthContext, id: string, withDetails: boolean) {
    const customer = await tx.customer.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: withDetails ? detailInclude : undefined,
    });
    if (!customer) {
      throw notFound('Customer');
    }
    return customer;
  }

  private async findChild(
    tx: Tx,
    ctx: AuthContext,
    kind: 'contact' | 'address',
    customerId: string,
    id: string,
  ) {
    await this.find(tx, ctx, customerId, false);
    const where = { id, customerId, organizationId: ctx.organizationId };
    const row =
      kind === 'contact'
        ? await tx.customerContact.findFirst({ where })
        : await tx.customerAddress.findFirst({ where });
    if (!row) {
      throw notFound(kind === 'contact' ? 'Contact' : 'Address');
    }
    return row;
  }

  private async assertNotDuplicate(tx: Tx, ctx: AuthContext, body: CustomerFields, exceptId?: string) {
    const conditions: Prisma.CustomerWhereInput[] = [];
    if (body.mobile) conditions.push({ mobileE164: body.mobile });
    if (body.email) conditions.push({ email: body.email });
    if (body.gstin) conditions.push({ gstin: body.gstin });
    if (conditions.length === 0) {
      return;
    }
    const existing = await tx.customer.findFirst({
      where: {
        organizationId: ctx.organizationId,
        deletedAt: null,
        OR: conditions,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true, customerNumber: true, name: true, mobileE164: true, email: true, gstin: true },
    });
    if (existing) {
      const matchedOn =
        body.gstin && existing.gstin === body.gstin
          ? 'gstin'
          : body.mobile && existing.mobileE164 === body.mobile
            ? 'mobile'
            : 'email';
      throw conflict('DUPLICATE_CUSTOMER', `A customer with the same ${matchedOn} already exists`, {
        customerId: existing.id,
        customerNumber: existing.customerNumber,
        name: existing.name,
        matchedOn,
      });
    }
  }

  private contactColumns<T extends Partial<z.infer<typeof contactBody>>>(contact: T) {
    const { mobile, ...rest } = contact;
    return { ...rest, ...(mobile !== undefined ? { mobileE164: mobile } : {}) };
  }

  private onePrimary(contacts: z.infer<typeof contactBody>[]) {
    const primary = Math.max(
      0,
      contacts.findIndex((c) => c.isPrimary),
    );
    return contacts.map((c, index) => ({ ...c, isPrimary: index === primary }));
  }

  private oneDefaultPerType(addresses: z.infer<typeof addressBody>[]) {
    return addresses.map((address, index) => {
      const sameType = addresses.filter((a) => a.type === address.type);
      const defaultIndex = Math.max(
        0,
        sameType.findIndex((a) => a.isDefault),
      );
      return { ...address, isDefault: sameType[defaultIndex] === addresses[index] };
    });
  }
}
