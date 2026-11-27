import { Injectable } from '@nestjs/common';
import type { Prisma } from '@crm/db';
import { z } from 'zod';
import { conflict, notFound, unprocessable } from '../../common/errors';
import { gstin, gstinParts, pan, phoneE164 } from '../../common/india';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { email, optionalText, stateCode, text } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { AuditService } from '../core/audit.service';
import { formatDocumentNumber, NumberingService } from '../core/numbering';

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
export const updateCustomerBody = z.object(customerFields).partial();
export const listCustomersQuery = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().describe('Search name, company, mobile, e-mail, GSTIN or number'),
  customerType: z.enum(['b2b', 'b2c', 'dealer', 'institution', 'government']).optional(),
  stateCode: stateCode.optional(),
  sort: sortParam(['name', 'customerNumber', 'createdAt', 'updatedAt'], 'name'),
});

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
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listCustomersQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.CustomerWhereInput = {
        organizationId: ctx.organizationId,
        deletedAt: null,
        customerType: query.customerType,
        stateCode: query.stateCode,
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
      const [rows, total] = await Promise.all([
        tx.customer.findMany({ where, orderBy: toOrderBy(query.sort), ...pageArgs(query) }),
        tx.customer.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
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
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id, false);
      const body = normaliseTaxIds({
        ...input,
        gstin: input.gstin === undefined ? before.gstin : input.gstin,
      });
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
          title: `Follow-up (${f.channel}) due ${f.dueAt.toISOString()}`,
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

  private async assertNotDuplicate(tx: Tx, ctx: AuthContext, body: CustomerFields) {
    const conditions: Prisma.CustomerWhereInput[] = [];
    if (body.mobile) conditions.push({ mobileE164: body.mobile });
    if (body.email) conditions.push({ email: body.email });
    if (body.gstin) conditions.push({ gstin: body.gstin });
    if (conditions.length === 0) {
      return;
    }
    const existing = await tx.customer.findFirst({
      where: { organizationId: ctx.organizationId, deletedAt: null, OR: conditions },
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
