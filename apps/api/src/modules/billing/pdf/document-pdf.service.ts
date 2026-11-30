import { Controller, Get, Injectable, Param, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { CompanySettings, Customer, CustomerAddress, GstNoteType, Prisma } from '@crm/db';
import type { Response } from 'express';
import { z } from 'zod';
import { toDay } from '../../../common/dates';
import { forbidden } from '../../../common/errors';
import { stateLabel } from '../../../common/gst-reference';
import type { AuthContext } from '../../../common/request-context';
import { idParam } from '../../../common/schemas';
import { TenantDb, type Tx } from '../../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../../access/access.decorators';
import { sendFile } from '../../files/files';
import { bankSnapshot, partySnapshots, sellerSnapshot } from '../document-builder';
import { GstNotesService } from '../gst-notes';
import { amountInWords, rupees } from '../gst';
import { ProformaService } from '../proforma';
import { QuotationsService } from '../quotations';
import { TaxInvoicesService } from '../tax-invoices';
import {
  renderPdf,
  type PrintableDocument,
  type PrintableLine,
  type PrintableParty,
  type TaxSummaryRow,
} from './pdf-renderer';
import { FileStore } from '../../files/files';

type Seller = ReturnType<typeof sellerSnapshot>;
type Parties = ReturnType<typeof partySnapshots>;
type BillTo = Parties['billTo'];
type Bank = ReturnType<typeof bankSnapshot>;

/** Fields common to quotation, proforma and tax invoice lines. */
interface StoredLine {
  lineNo: number;
  productId: string | null;
  itemType: 'product' | 'charge' | 'optional';
  description: string;
  hsnCode: string | null;
  unit: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableValue: Prisma.Decimal;
  gstRate: Prisma.Decimal;
  cessRate: Prisma.Decimal;
  cgst: Prisma.Decimal;
  sgst: Prisma.Decimal;
  igst: Prisma.Decimal;
  cess: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

interface StoredTotals {
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  chargesTotal: Prisma.Decimal;
  taxableTotal: Prisma.Decimal;
  cgstTotal: Prisma.Decimal;
  sgstTotal: Prisma.Decimal;
  igstTotal: Prisma.Decimal;
  cessTotal: Prisma.Decimal;
  roundOff: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
}

const COPIES = {
  original: 'ORIGINAL FOR RECIPIENT',
  duplicate: 'DUPLICATE FOR TRANSPORTER',
  triplicate: 'TRIPLICATE FOR SUPPLIER',
} as const;

export const pdfQuery = z.object({
  download: z.enum(['true', 'false', '1', '0']).optional(),
});
export const invoicePdfQuery = pdfQuery.extend({
  copy: z.enum(['original', 'duplicate', 'triplicate']).default('original'),
});

const REASONS: Record<string, string> = {
  goods_returned: 'Goods returned',
  price_reduction: 'Price reduction',
  discount_after_sale: 'Discount after sale',
  deficiency_in_service: 'Deficiency in service',
  price_increase: 'Price increase',
  additional_quantity: 'Additional quantity',
  correction: 'Correction of invoice',
  other: 'Other',
};

export interface RenderedPdf {
  fileName: string;
  contentType: 'application/pdf';
  content: Buffer;
}

/** Documents that can be printed and sent to customers. */
export const BILLING_DOCUMENT_TYPES = [
  'quotation',
  'proforma_invoice',
  'tax_invoice',
  'credit_note',
  'debit_note',
] as const;
export type BillingDocumentType = (typeof BILLING_DOCUMENT_TYPES)[number];

const READ_PERMISSION = {
  quotation: 'quotation.read',
  proforma_invoice: 'proforma.read',
  tax_invoice: 'invoice.read',
  credit_note: 'invoice.read',
  debit_note: 'invoice.read',
} as const;

/** "2026-11-27" → "27 Nov 2026". */
function printDate(value: Date | string | null | undefined): string {
  const day = typeof value === 'string' ? value : toDay(value ?? null);
  if (!day) return '';
  const [year, month, date] = day.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(date)} ${months[Number(month) - 1]} ${year}`;
}

const fixed = (value: Prisma.Decimal) => value.toFixed(2);

function fileName(title: string, number: string | null): string {
  return `${title}-${(number ?? 'draft').replace(/[^\w-]+/g, '-')}.pdf`;
}

function sellerBlock(seller: Seller) {
  const cityLine = [seller.address.city, seller.address.pincode].filter(Boolean).join(' - ');
  return {
    name: seller.legalName,
    tradeName: seller.tradeName,
    lines: [
      seller.address.line1 ?? '',
      seller.address.line2 ?? '',
      cityLine,
      seller.stateCode ? `State: ${stateLabel(seller.stateCode)}` : '',
    ],
    gstin: seller.gstin,
    pan: seller.pan,
    contact: [[seller.phone, seller.email].filter(Boolean).join('  |  '), seller.website ?? ''],
  };
}

function party(heading: string, data: BillTo | { name: string; address: BillTo['address'] }): PrintableParty {
  const full = 'gstin' in data ? data : null;
  const address = data.address;
  const name = full?.companyName ?? data.name;
  return {
    heading,
    name,
    lines: [
      full?.companyName && full.companyName !== full.name ? `Attn: ${full.name}` : '',
      address?.line1 ?? '',
      address?.line2 ?? '',
      [address?.city, address?.pincode].filter(Boolean).join(' - '),
    ],
    gstin: full ? full.gstin : undefined,
    state: stateLabel(address?.stateCode ?? full?.stateCode ?? null) || null,
    contact: full ? [full.mobile, full.email].filter(Boolean).join('  |  ') || null : null,
  };
}

function bankRows(bank: Bank | null): [string, string][] {
  if (!bank) return [];
  return (
    [
      ['Bank', bank.bankName],
      ['Account name', bank.accountName],
      ['Account number', bank.accountNumber],
      ['IFSC', bank.ifsc],
      ['Branch', bank.branch],
      ['UPI', bank.upiId],
    ] as [string, string | null][]
  ).filter((row): row is [string, string] => Boolean(row[1]));
}

function totalRows(t: StoredTotals, intra: boolean): [string, string][] {
  const rows: [string, string][] = [['Subtotal', fixed(t.subtotal)]];
  if (t.discountTotal.gt(0)) rows.push(['Discount', `-${fixed(t.discountTotal)}`]);
  if (t.chargesTotal.gt(0)) rows.push(['Charges', fixed(t.chargesTotal)]);
  rows.push(['Taxable value', fixed(t.taxableTotal)]);
  if (intra) {
    rows.push(['CGST', fixed(t.cgstTotal)], ['SGST', fixed(t.sgstTotal)]);
  } else {
    rows.push(['IGST', fixed(t.igstTotal)]);
  }
  if (t.cessTotal.gt(0)) rows.push(['Cess', fixed(t.cessTotal)]);
  if (!t.roundOff.isZero()) rows.push(['Round off', fixed(t.roundOff)]);
  return rows;
}

function toLine(item: StoredLine, details: string[] = [], image?: string): PrintableLine {
  return {
    lineNo: item.lineNo,
    description: item.description,
    details,
    hsn: item.hsnCode,
    quantity: item.quantity.toFixed(3),
    unit: item.unit,
    rate: fixed(item.unitPrice),
    discount: fixed(item.discountAmount),
    taxable: fixed(item.taxableValue),
    gstRate: item.gstRate.toFixed(2),
    cessRate: item.cessRate.toFixed(2),
    cgst: fixed(item.cgst),
    sgst: fixed(item.sgst),
    igst: fixed(item.igst),
    cess: fixed(item.cess),
    total: fixed(item.lineTotal),
    optional: item.itemType === 'optional',
    image,
  };
}

/** Tax per HSN/SAC code, summed exactly (billed lines only). */
export function taxSummary(
  lines: {
    hsn: string | null;
    taxable: string;
    cgst: string;
    sgst: string;
    igst: string;
    cess: string;
    optional?: boolean;
  }[],
): TaxSummaryRow[] {
  const rows = new Map<string, TaxSummaryRow>();
  for (const line of lines) {
    if (line.optional) continue;
    const key = line.hsn ?? 'Not given';
    const row = rows.get(key) ?? {
      hsn: key,
      taxable: '0.00',
      cgst: '0.00',
      sgst: '0.00',
      igst: '0.00',
      cess: '0.00',
      tax: '0.00',
    };
    row.taxable = rupees.add(row.taxable, line.taxable);
    row.cgst = rupees.add(row.cgst, line.cgst);
    row.sgst = rupees.add(row.sgst, line.sgst);
    row.igst = rupees.add(row.igst, line.igst);
    row.cess = rupees.add(row.cess, line.cess);
    row.tax = rupees.add(row.cgst, row.sgst, row.igst, row.cess);
    rows.set(key, row);
  }
  return [...rows.values()];
}

const dataUrl = (file: { contentType: string; content: Uint8Array }) =>
  `data:${file.contentType};base64,${Buffer.from(file.content).toString('base64')}`;

/**
 * Builds the printable form of every billing document and renders it. Documents are loaded
 * through their own services, so the same permission and ownership checks apply as for viewing.
 */
@Injectable()
export class DocumentPdfService {
  constructor(
    private readonly db: TenantDb,
    private readonly quotations: QuotationsService,
    private readonly proformas: ProformaService,
    private readonly invoices: TaxInvoicesService,
    private readonly notes: GstNotesService,
    private readonly files: FileStore,
  ) {}

  /**
   * The PDF of any billing document (the original copy for tax invoices). Used when sending, so
   * it checks the read permission itself: being allowed to send e-mail or WhatsApp is not enough.
   */
  render(ctx: AuthContext, type: BillingDocumentType, id: string): Promise<RenderedPdf> {
    const permission = READ_PERMISSION[type];
    if (!ctx.permissions.has(permission)) {
      throw forbidden(`You need the ${permission} permission to send this document`);
    }
    switch (type) {
      case 'quotation':
        return this.quotation(ctx, id);
      case 'proforma_invoice':
        return this.proforma(ctx, id);
      case 'tax_invoice':
        return this.taxInvoice(ctx, id, 'original');
      case 'credit_note':
        return this.note(ctx, 'credit', id);
      case 'debit_note':
        return this.note(ctx, 'debit', id);
    }
  }

  async quotation(ctx: AuthContext, id: string): Promise<RenderedPdf> {
    const q = await this.quotations.get(ctx, id);
    const extra = await this.db.run(ctx.organizationId, async (tx) => ({
      ...(await this.common(tx, ctx)),
      customer: await this.customer(tx, ctx, q.customerId),
      products: await this.productExtras(
        tx,
        ctx,
        q.items.map((item) => item.productId).filter((value): value is string => Boolean(value)),
      ),
    }));
    const intra = q.supplyType === 'intra';
    const parties = partySnapshots(extra.customer);
    const number = q.revision ? `${q.quotationNumber} R${q.revision}` : q.quotationNumber;
    const terms = [
      q.terms ?? extra.settings.defaultTerms,
      q.paymentTerms ? `Payment terms: ${q.paymentTerms}` : null,
    ]
      .filter(Boolean)
      .join('\n\n');
    const doc: PrintableDocument = {
      ...this.branding(extra.settings, extra.logo),
      title: 'QUOTATION',
      watermark: { revised: 'SUPERSEDED', rejected: 'REJECTED', expired: 'EXPIRED' }[q.status as string],
      seller: sellerBlock(sellerSnapshot(extra.settings)),
      meta: [
        ['Quotation no.', number],
        ['Date', printDate(q.quotationDate)],
        ['Valid until', printDate(q.validUntil)],
        ['Place of supply', stateLabel(q.placeOfSupplyState)],
        ...(q.owner ? ([['Prepared by', q.owner.name]] as [string, string][]) : []),
      ],
      parties: [party('Bill to', parties.billTo), party('Ship to', parties.shipTo)],
      supplyType: q.supplyType,
      lines: q.items.map((item) => {
        const product = item.productId ? extra.products.get(item.productId) : undefined;
        return toLine(item, product?.details ?? [], product?.image);
      }),
      totals: totalRows(q, intra),
      grandTotal: ['Total (incl. GST)', fixed(q.grandTotal)],
      amountInWords: amountInWords(fixed(q.grandTotal)),
      terms: terms || null,
      notes: q.notes,
      footer: 'Computer-generated quotation. Prices and taxes as on the quotation date.',
    };
    return {
      fileName: fileName('Quotation', number),
      contentType: 'application/pdf',
      content: await renderPdf(doc),
    };
  }

  async proforma(ctx: AuthContext, id: string): Promise<RenderedPdf> {
    const p = await this.proformas.get(ctx, id);
    const extra = await this.db.run(ctx.organizationId, async (tx) => ({
      ...(await this.common(tx, ctx)),
      customer: p.billToSnapshot ? null : await this.customer(tx, ctx, p.customerId),
    }));
    const intra = p.supplyType === 'intra';
    const live = extra.customer ? partySnapshots(extra.customer) : null;
    const billTo = (p.billToSnapshot as BillTo | null) ?? live!.billTo;
    const shipTo = (p.shipToSnapshot as Parties['shipTo'] | null) ?? live!.shipTo;
    const doc: PrintableDocument = {
      ...this.branding(extra.settings, extra.logo),
      title: 'PROFORMA INVOICE',
      subtitle: 'This is not a tax invoice',
      watermark: p.status === 'draft' ? 'DRAFT' : p.status === 'cancelled' ? 'CANCELLED' : undefined,
      seller: sellerBlock((p.sellerSnapshot as Seller | null) ?? sellerSnapshot(extra.settings)),
      meta: [
        ['Proforma no.', p.proformaNumber ?? 'Draft'],
        ['Date', printDate(p.proformaDate)],
        ...(p.validUntil ? ([['Valid until', printDate(p.validUntil)]] as [string, string][]) : []),
        ['Place of supply', stateLabel(p.placeOfSupplyState)],
        ...(p.quotation ? ([['Quotation ref.', p.quotation.quotationNumber]] as [string, string][]) : []),
      ],
      parties: [party('Bill to', billTo), party('Ship to', shipTo)],
      supplyType: p.supplyType,
      lines: p.items.map((item) => toLine(item)),
      totals: totalRows(p, intra),
      grandTotal: ['Amount payable', fixed(p.grandTotal)],
      amountInWords: amountInWords(fixed(p.grandTotal)),
      bank: bankRows((p.bankDetailsSnapshot as Bank | null) ?? bankSnapshot(extra.settings)),
      terms: p.terms ?? extra.settings.defaultPaymentTerms,
      notes: p.notes,
      footer: 'Proforma invoice for advance payment. A GST tax invoice will be issued on supply.',
    };
    return {
      fileName: fileName('Proforma', p.proformaNumber),
      contentType: 'application/pdf',
      content: await renderPdf(doc),
    };
  }

  async taxInvoice(ctx: AuthContext, id: string, copy: keyof typeof COPIES): Promise<RenderedPdf> {
    const inv = await this.invoices.get(ctx, id);
    const extra = await this.db.run(ctx.organizationId, async (tx) => ({
      ...(await this.common(tx, ctx)),
      customer: inv.billToSnapshot ? null : await this.customer(tx, ctx, inv.customerId),
    }));
    const intra = inv.supplyType === 'intra';
    const live = extra.customer ? partySnapshots(extra.customer) : null;
    const billTo = (inv.billToSnapshot as BillTo | null) ?? live!.billTo;
    const shipTo = (inv.shipToSnapshot as Parties['shipTo'] | null) ?? live!.shipTo;
    const lines = inv.items.map((item) => toLine(item));
    const references: [string, string][] = [];
    if (inv.proformaInvoice?.proformaNumber)
      references.push(['Proforma ref.', inv.proformaInvoice.proformaNumber]);
    if (inv.quotation) references.push(['Quotation ref.', inv.quotation.quotationNumber]);
    if (inv.irn) references.push(['IRN', inv.irn]);
    const doc: PrintableDocument = {
      ...this.branding(extra.settings, extra.logo),
      title: 'TAX INVOICE',
      copyLabel: inv.status === 'issued' ? COPIES[copy] : undefined,
      watermark: inv.status === 'draft' ? 'DRAFT' : inv.status === 'cancelled' ? 'CANCELLED' : undefined,
      seller: sellerBlock((inv.sellerSnapshot as Seller | null) ?? sellerSnapshot(extra.settings)),
      meta: [
        ['Invoice no.', inv.invoiceNumber ?? 'Draft'],
        ['Invoice date', inv.invoiceDate ? printDate(inv.invoiceDate) : 'Not issued'],
        ...(inv.dueDate ? ([['Due date', printDate(inv.dueDate)]] as [string, string][]) : []),
        ['Place of supply', stateLabel(inv.placeOfSupplyState)],
        ['Reverse charge', 'No'],
        ...references,
      ],
      parties: [party('Bill to', billTo), party('Ship to', shipTo)],
      supplyType: inv.supplyType,
      lines,
      totals: totalRows(inv, intra),
      grandTotal: ['Invoice total', fixed(inv.grandTotal)],
      amountInWords: inv.amountInWords ?? amountInWords(fixed(inv.grandTotal)),
      taxSummary: taxSummary(lines),
      bank: bankRows(bankSnapshot(extra.settings)),
      terms: inv.terms ?? extra.settings.defaultPaymentTerms,
      notes: inv.notes,
      footer:
        'Certified that the particulars given above are true and correct. Computer-generated tax invoice.',
    };
    return {
      fileName: fileName('Invoice', inv.invoiceNumber),
      contentType: 'application/pdf',
      content: await renderPdf(doc),
    };
  }

  async note(ctx: AuthContext, type: GstNoteType, id: string): Promise<RenderedPdf> {
    const note = await this.notes.get(ctx, type, id);
    const common = await this.db.run(ctx.organizationId, (tx) => this.common(tx, ctx));
    const intra = note.supplyType === 'intra';
    const lines: PrintableLine[] = note.items.map((item) => ({
      lineNo: item.lineNo,
      description: item.description,
      details: [],
      hsn: item.hsnCode,
      quantity: item.quantity ? item.quantity.toFixed(3) : null,
      unit: item.quantity ? item.unit : null,
      rate: null,
      discount: null,
      taxable: fixed(item.taxableValue),
      gstRate: item.gstRate.toFixed(2),
      cessRate: item.cessRate.toFixed(2),
      cgst: fixed(item.cgst),
      sgst: fixed(item.sgst),
      igst: fixed(item.igst),
      cess: fixed(item.cess),
      total: fixed(item.lineTotal),
    }));
    const title = type === 'credit' ? 'CREDIT NOTE' : 'DEBIT NOTE';
    const totals: [string, string][] = [['Taxable value', fixed(note.taxableTotal)]];
    if (intra) totals.push(['CGST', fixed(note.cgstTotal)], ['SGST', fixed(note.sgstTotal)]);
    else totals.push(['IGST', fixed(note.igstTotal)]);
    if (note.cessTotal.gt(0)) totals.push(['Cess', fixed(note.cessTotal)]);
    if (!note.roundOff.isZero()) totals.push(['Round off', fixed(note.roundOff)]);
    const doc: PrintableDocument = {
      ...this.branding(common.settings, common.logo),
      title,
      subtitle: 'Issued under section 34 of the CGST Act',
      watermark: note.status === 'cancelled' ? 'CANCELLED' : undefined,
      seller: sellerBlock(note.sellerSnapshot as Seller),
      meta: [
        [`${type === 'credit' ? 'Credit' : 'Debit'} note no.`, note.noteNumber],
        ['Date', printDate(note.noteDate)],
        ['Against invoice', note.taxInvoice.invoiceNumber ?? ''],
        ['Invoice date', printDate(note.taxInvoice.invoiceDate)],
        ['Place of supply', stateLabel(note.placeOfSupplyState)],
        ['Reason', REASONS[note.reason] ?? note.reason],
      ],
      parties: [party('Recipient', note.billToSnapshot as BillTo)],
      supplyType: note.supplyType,
      lines,
      totals,
      grandTotal: [type === 'credit' ? 'Total credit' : 'Total debit', fixed(note.grandTotal)],
      amountInWords: note.amountInWords,
      taxSummary: taxSummary(lines),
      notes: note.reasonText,
      footer: `Computer-generated ${title.toLowerCase()}.`,
    };
    return {
      fileName: fileName(type === 'credit' ? 'Credit-note' : 'Debit-note', note.noteNumber),
      contentType: 'application/pdf',
      content: await renderPdf(doc),
    };
  }

  private branding(settings: CompanySettings, logo: string | undefined) {
    return {
      brandColor: settings.brandColor,
      logo,
      signatory: { company: settings.tradeName ?? settings.legalName, name: settings.signatoryName },
    };
  }

  private async common(tx: Tx, ctx: AuthContext) {
    const settings = await tx.companySettings.findUniqueOrThrow({
      where: { organizationId: ctx.organizationId },
    });
    let logo: string | undefined;
    if (settings.logoFileId) {
      const file = await tx.storedFile.findFirst({
        where: { id: settings.logoFileId, organizationId: ctx.organizationId },
        select: { contentType: true, content: true, storageKey: true },
      });
      logo = file
        ? dataUrl({ contentType: file.contentType, content: await this.files.contentOf(file) })
        : undefined;
    }
    return { settings, logo };
  }

  private async customer(
    tx: Tx,
    ctx: AuthContext,
    id: string,
  ): Promise<Customer & { addresses: CustomerAddress[] }> {
    return tx.customer.findFirstOrThrow({
      where: { id, organizationId: ctx.organizationId },
      include: { addresses: { orderBy: { isDefault: 'desc' } } },
    });
  }

  /** Key specifications and the main image (JPEG/PNG) of each catalogue product, for quotations. */
  private async productExtras(tx: Tx, ctx: AuthContext, ids: string[]) {
    const products = await tx.product.findMany({
      where: { id: { in: [...new Set(ids)] }, organizationId: ctx.organizationId },
      select: {
        id: true,
        specifications: {
          orderBy: { sortOrder: 'asc' },
          take: 6,
          select: { attribute: true, value: true, unit: true },
        },
        files: {
          where: { kind: 'image', file: { contentType: { in: ['image/jpeg', 'image/png'] } } },
          orderBy: { sortOrder: 'asc' },
          take: 1,
          select: { file: { select: { contentType: true, content: true, storageKey: true } } },
        },
      },
    });
    const entries = [];
    for (const product of products) {
      const file = product.files[0]?.file;
      entries.push([
        product.id,
        {
          details: product.specifications.map(
            (spec) => `${spec.attribute}: ${spec.value}${spec.unit ? ` ${spec.unit}` : ''}`,
          ),
          image: file
            ? dataUrl({ contentType: file.contentType, content: await this.files.contentOf(file) })
            : undefined,
        },
      ] as const);
    }
    return new Map(entries);
  }
}

type IdParam = z.infer<typeof idParam>;
const disposition = (query: z.infer<typeof pdfQuery>) =>
  query.download === 'true' || query.download === '1' ? 'attachment' : 'inline';

@ApiTags('Document PDFs')
@Controller()
export class DocumentPdfController {
  constructor(private readonly pdfs: DocumentPdfService) {}

  @Get('quotations/:id/pdf')
  @RequirePermission('quotation.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Branded quotation PDF (logo, product specifications and images, terms)' })
  async quotation(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Query({ schema: pdfQuery }) query: z.infer<typeof pdfQuery>,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.pdfs.quotation(ctx, params.id), disposition(query));
  }

  @Get('proforma-invoices/:id/pdf')
  @RequirePermission('proforma.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Proforma invoice PDF (marked "not a tax invoice"; drafts are watermarked)' })
  async proforma(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Query({ schema: pdfQuery }) query: z.infer<typeof pdfQuery>,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.pdfs.proforma(ctx, params.id), disposition(query));
  }

  @Get('tax-invoices/:id/pdf')
  @RequirePermission('invoice.read')
  @ApiProduces('application/pdf')
  @ApiOperation({
    summary: 'GST tax invoice PDF with HSN tax summary',
    description:
      'copy=original|duplicate|triplicate prints the copy marking of rule 48. Drafts are watermarked.',
  })
  async taxInvoice(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Query({ schema: invoicePdfQuery }) query: z.infer<typeof invoicePdfQuery>,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.pdfs.taxInvoice(ctx, params.id, query.copy), disposition(query));
  }

  @Get('credit-notes/:id/pdf')
  @RequirePermission('invoice.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Credit note PDF' })
  async creditNote(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Query({ schema: pdfQuery }) query: z.infer<typeof pdfQuery>,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.pdfs.note(ctx, 'credit', params.id), disposition(query));
  }

  @Get('debit-notes/:id/pdf')
  @RequirePermission('invoice.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Debit note PDF' })
  async debitNote(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Query({ schema: pdfQuery }) query: z.infer<typeof pdfQuery>,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.pdfs.note(ctx, 'debit', params.id), disposition(query));
  }
}
