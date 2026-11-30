import { Injectable } from '@nestjs/common';
import { Prisma, type CompanySettings, type Customer, type CustomerAddress } from '@crm/db';
import { z } from 'zod';
import { localDate } from '../../common/dates';
import { notFound, unprocessable } from '../../common/errors';
import { GST_RATE_MESSAGE, isGstRate } from '../../common/gst-reference';
import { hsnCode } from '../../common/india';
import { money, optionalText, quantity, rate, stateCode } from '../../common/schemas';
import type { AuthContext } from '../../common/request-context';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import type { AuditService } from '../core/audit.service';
import { PricingService, type ResolvedPrice } from '../products/pricing';
import { calculateGst, GstInputError, supplyTypeFor, type GstLineInput, type SupplyKind } from './gst';

export const itemInput = z.object({
  productId: z
    .uuid()
    .nullish()
    .describe('Catalogue product; description, HSN, unit, price and rates default from it'),
  itemType: z.enum(['product', 'charge', 'optional']).default('product'),
  description: optionalText(500),
  hsnCode: hsnCode.nullish(),
  unit: z.string().trim().min(1).max(20).optional(),
  quantity,
  unitPrice: money.optional(),
  discountType: z.enum(['percent', 'amount']).default('percent'),
  discountValue: money.default('0'),
  gstRate: rate.refine(isGstRate, GST_RATE_MESSAGE).optional(),
  cessRate: rate.optional(),
});
export type ItemInput = z.infer<typeof itemInput>;

/** Fields shared by quotations, proforma invoices and tax invoices. */
export const documentInput = z.object({
  customerId: z.uuid(),
  placeOfSupplyState: stateCode
    .optional()
    .describe("Defaults to the customer's shipping, then billing address state, then the customer state"),
  items: z.array(itemInput).min(1).max(200),
  overallDiscountType: z.enum(['percent', 'amount']).default('amount'),
  overallDiscountValue: money.default('0'),
  terms: optionalText(5000),
  notes: optionalText(2000),
});
export type DocumentInput = z.infer<typeof documentInput>;

export const previewInput = documentInput.pick({
  customerId: true,
  placeOfSupplyState: true,
  items: true,
  overallDiscountType: true,
  overallDiscountValue: true,
});

type StoredItem = {
  productId: string | null;
  itemType: 'product' | 'charge' | 'optional';
  description: string;
  hsnCode: string | null;
  unit: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discountType: 'percent' | 'amount';
  discountValue: Prisma.Decimal;
  gstRate: Prisma.Decimal;
  cessRate: Prisma.Decimal;
};

/** Turns stored document lines back into inputs (for conversions, revisions and re-calculation on issue). */
export function inputsFromItems(items: StoredItem[]): ItemInput[] {
  return items.map((item) => ({
    productId: item.productId,
    itemType: item.itemType,
    description: item.description,
    hsnCode: item.hsnCode,
    unit: item.unit,
    quantity: item.quantity.toString(),
    unitPrice: item.unitPrice.toString(),
    discountType: item.discountType,
    discountValue: item.discountValue.toString(),
    gstRate: item.gstRate.toString(),
    cessRate: item.cessRate.toString(),
  }));
}

/** How each catalogue line compares with the product's pricing (for the builder and for audit). */
export interface LinePricing {
  lineNo: number;
  productId: string;
  /** Price the rules suggest for this customer, quantity and date. */
  suggested: ResolvedPrice;
  /** Unit price after line and overall discounts, before GST. */
  netUnitPrice: string;
  status: 'ok' | 'below_minimum' | 'above_maximum';
  /** Outside the limits, not already on the document, and the user cannot approve it. */
  needsApproval: boolean;
}

export interface PricingOptions {
  ctx: AuthContext;
  /** Rules are evaluated for this date (the document date). */
  date: string;
  /** 'enforce' refuses prices outside the limits unless approved; 'report' only flags them. */
  mode: 'enforce' | 'report';
  /** Lines already saved on this document: keeping their prices needs no new approval. */
  existing?: { productId: string | null; quantity: Prisma.Decimal; taxableValue: Prisma.Decimal }[];
}

export interface BuiltDocument {
  customer: Customer & { addresses: CustomerAddress[] };
  settings: CompanySettings;
  placeOfSupplyState: string;
  supplyType: SupplyKind;
  overallDiscountType: 'percent' | 'amount';
  overallDiscountValue: string;
  totals: {
    subtotal: string;
    discountTotal: string;
    chargesTotal: string;
    taxableTotal: string;
    cgstTotal: string;
    sgstTotal: string;
    igstTotal: string;
    cessTotal: string;
    roundOff: string;
    grandTotal: string;
  };
  taxTotal: string;
  items: Omit<Prisma.QuotationItemCreateManyInput, 'quotationId'>[];
  /** Present when the build was asked to apply pricing rules and limits. */
  pricing?: LinePricing[];
}

function address(a: CustomerAddress | undefined) {
  return a
    ? {
        line1: a.line1,
        line2: a.line2,
        city: a.city,
        stateCode: a.stateCode,
        pincode: a.pincode,
        country: a.country,
      }
    : null;
}

/** Copies of party details frozen into a document when it is issued. */
export function sellerSnapshot(s: CompanySettings) {
  return {
    legalName: s.legalName,
    tradeName: s.tradeName,
    gstin: s.gstin,
    pan: s.pan,
    stateCode: s.stateCode,
    address: {
      line1: s.addressLine1,
      line2: s.addressLine2,
      city: s.city,
      pincode: s.pincode,
      country: s.country,
    },
    phone: s.phone,
    email: s.email,
    website: s.website,
  };
}

export function bankSnapshot(s: CompanySettings) {
  return {
    bankName: s.bankName,
    accountName: s.bankAccountName,
    accountNumber: s.bankAccountNumber,
    ifsc: s.bankIfsc,
    branch: s.bankBranch,
    upiId: s.upiId,
  };
}

export function partySnapshots(customer: Customer & { addresses: CustomerAddress[] }) {
  const billing =
    customer.addresses.find((a) => a.type === 'billing' && a.isDefault) ??
    customer.addresses.find((a) => a.type === 'billing');
  const shipping =
    customer.addresses.find((a) => a.type === 'shipping' && a.isDefault) ??
    customer.addresses.find((a) => a.type === 'shipping');
  const billTo = {
    customerNumber: customer.customerNumber,
    name: customer.name,
    companyName: customer.companyName,
    gstin: customer.gstin,
    stateCode: customer.stateCode,
    mobile: customer.mobileE164,
    email: customer.email,
    address: address(billing),
  };
  return {
    billTo,
    shipTo: shipping ? { name: customer.companyName ?? customer.name, address: address(shipping) } : billTo,
  };
}

/**
 * Records prices outside the minimum/maximum that a user with quotation.discount_approve put on a
 * document (the approval), so managers can review every exception later.
 */
export async function recordPriceExceptions(
  audit: AuditService,
  tx: Tx,
  ctx: AuthContext,
  quotationId: string,
  built: BuiltDocument,
  existing: PricingOptions['existing'] = [],
) {
  const agreed = new Set(
    existing
      .filter((line) => line.productId && !new Prisma.Decimal(line.quantity).isZero())
      .map(
        (line) => `${line.productId}:${new Prisma.Decimal(line.taxableValue).div(line.quantity).toFixed(2)}`,
      ),
  );
  const exceptions = (built.pricing ?? []).filter(
    (line) => line.status !== 'ok' && !agreed.has(`${line.productId}:${line.netUnitPrice}`),
  );
  if (exceptions.length === 0) return;
  await audit.record(tx, ctx, {
    action: 'quotation.price_exception_approved',
    entityType: 'quotation',
    entityId: quotationId,
    after: exceptions.map((line) => ({
      lineNo: line.lineNo,
      productId: line.productId,
      netUnitPrice: line.netUnitPrice,
      status: line.status,
      minSellingPrice: line.suggested.minSellingPrice,
      maxSellingPrice: line.suggested.maxSellingPrice,
    })),
  });
}

/**
 * Resolves product defaults, determines the place of supply and supply type, and computes every
 * line and total with the GST engine. Nothing is trusted from the client except quantities,
 * prices and discounts it is allowed to set.
 */
@Injectable()
export class DocumentBuilder {
  constructor(
    private readonly db: TenantDb,
    private readonly prices: PricingService,
  ) {}

  /** Totals and lines as they would be saved, without saving (live preview in the builders). */
  preview(ctx: AuthContext, body: z.infer<typeof previewInput>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const built = await this.build(tx, ctx.organizationId, body, {
        pricing: { ctx, date: localDate(new Date(), ctx.timezone), mode: 'report' },
      });
      return {
        placeOfSupplyState: built.placeOfSupplyState,
        supplyType: built.supplyType,
        totals: { ...built.totals, taxTotal: built.taxTotal },
        items: built.items,
        pricing: built.pricing ?? [],
      };
    });
  }

  async build(
    tx: Tx,
    organizationId: string,
    input: Pick<
      DocumentInput,
      'customerId' | 'placeOfSupplyState' | 'items' | 'overallDiscountType' | 'overallDiscountValue'
    >,
    options: {
      /** New documents need an active customer; drafts, revisions and conversions do not. */
      requireActiveCustomer?: boolean;
      /**
       * New pricing decisions (new or edited lines): default prices from pricing rules and the
       * minimum/maximum selling price check. Conversions and revisions copy prices unchanged.
       */
      pricing?: PricingOptions;
    } = {},
  ): Promise<BuiltDocument> {
    const settings = await tx.companySettings.findUniqueOrThrow({ where: { organizationId } });
    if (!settings.stateCode) {
      throw unprocessable(
        'COMPANY_STATE_REQUIRED',
        'Set your GST state (or GSTIN) in company settings first',
      );
    }
    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, organizationId, deletedAt: null },
      include: { addresses: { orderBy: { isDefault: 'desc' } } },
    });
    if (!customer) {
      throw notFound('Customer');
    }
    if (options.requireActiveCustomer && !customer.isActive) {
      throw unprocessable(
        'CUSTOMER_INACTIVE',
        'This customer is deactivated. Reactivate the customer before starting a new document.',
        [{ path: 'customerId', message: 'is deactivated' }],
      );
    }
    const placeOfSupplyState =
      input.placeOfSupplyState ??
      customer.addresses.find((a) => a.type === 'shipping')?.stateCode ??
      customer.addresses.find((a) => a.type === 'billing')?.stateCode ??
      customer.stateCode;
    if (!placeOfSupplyState) {
      throw unprocessable(
        'PLACE_OF_SUPPLY_REQUIRED',
        "Give the place of supply, or add the customer's state or an address",
        [{ path: 'placeOfSupplyState', message: 'is required for this customer' }],
      );
    }
    const supplyType = supplyTypeFor(settings.stateCode, placeOfSupplyState);

    const productIds = [
      ...new Set(input.items.map((item) => item.productId).filter((id): id is string => Boolean(id))),
    ];
    const products = new Map(
      (await tx.product.findMany({ where: { id: { in: productIds }, organizationId, deletedAt: null } })).map(
        (p) => [p.id, p],
      ),
    );

    // Pricing rules apply to catalogue lines (not charges) when this is a new pricing decision.
    const priced = input.items.map((item) => {
      const product = item.productId ? products.get(item.productId) : undefined;
      return options.pricing && product && item.itemType !== 'charge' ? product : undefined;
    });
    const resolvedPrices = options.pricing
      ? await this.prices.resolveLines(
          tx,
          organizationId,
          customer,
          priced.flatMap((product, index) =>
            product ? [{ product, quantity: input.items[index].quantity }] : [],
          ),
          options.pricing.date,
        )
      : [];
    let next = 0;
    const suggestions = priced.map((product) => (product ? resolvedPrices[next++] : undefined));

    const resolved = input.items.map((item, index) => {
      const product = item.productId ? products.get(item.productId) : undefined;
      if (item.productId && !product) {
        throw unprocessable('INVALID_PRODUCT', 'A product on this document does not exist', [
          { path: `items.${index}.productId`, message: 'product not found' },
        ]);
      }
      const labels: Record<string, string> = {
        description: 'description',
        unitPrice: 'price',
        gstRate: 'GST rate',
      };
      const missing = (field: string) =>
        unprocessable('ITEM_INCOMPLETE', `Line ${index + 1} needs a ${labels[field] ?? field}`, [
          { path: `items.${index}.${field}`, message: 'is required' },
        ]);
      const description = item.description ?? product?.name;
      const unitPrice = item.unitPrice ?? suggestions[index]?.unitPrice ?? product?.sellingPrice.toString();
      const gstRate = item.gstRate ?? product?.gstRate.toString();
      if (!description) throw missing('description');
      if (unitPrice === undefined) throw missing('unitPrice');
      if (gstRate === undefined) throw missing('gstRate');
      return {
        productId: item.productId ?? null,
        itemType: item.itemType,
        description,
        hsnCode: item.hsnCode ?? product?.hsnCode ?? null,
        unit: item.unit ?? product?.unit ?? 'nos',
        quantity: item.quantity,
        unitPrice,
        discountType: item.discountType,
        discountValue: item.discountValue,
        gstRate,
        cessRate: item.cessRate ?? product?.cessRate.toString() ?? '0',
      };
    });

    let result;
    try {
      result = calculateGst({
        lines: resolved.map((r): GstLineInput => r),
        supplyType,
        overallDiscountType: input.overallDiscountType,
        overallDiscountValue: input.overallDiscountValue,
        roundOff: settings.roundOffTotals,
      });
    } catch (error) {
      if (error instanceof GstInputError) {
        throw unprocessable('INVALID_AMOUNTS', error.message, [{ path: error.path, message: error.message }]);
      }
      throw error;
    }

    const pricing = options.pricing
      ? this.checkPrices(input.items, result.lines, suggestions, options.pricing)
      : undefined;

    const { taxTotal, ...totals } = result.totals;
    return {
      pricing,
      customer,
      settings,
      placeOfSupplyState,
      supplyType,
      overallDiscountType: input.overallDiscountType,
      overallDiscountValue: input.overallDiscountValue,
      totals,
      taxTotal,
      items: resolved.map((r, index) => {
        const line = result.lines[index];
        return {
          organizationId,
          productId: r.productId,
          lineNo: index + 1,
          itemType: r.itemType,
          description: r.description,
          hsnCode: r.hsnCode,
          unit: r.unit,
          quantity: r.quantity,
          unitPrice: r.unitPrice,
          discountType: r.discountType,
          discountValue: r.discountValue,
          discountAmount: line.discountAmount,
          taxableValue: line.taxableValue,
          gstRate: r.gstRate,
          cessRate: r.cessRate,
          cgst: line.cgst,
          sgst: line.sgst,
          igst: line.igst,
          cess: line.cess,
          lineTotal: line.lineTotal,
        };
      }),
    };
  }
  /**
   * Compares each catalogue line's net unit price (after line and overall discounts) with the
   * product's minimum and maximum selling price. A price already saved on the document stays
   * allowed; anything new outside the limits needs quotation.discount_approve.
   */
  private checkPrices(
    items: ItemInput[],
    lines: { taxableValue: string }[],
    suggestions: (ResolvedPrice | undefined)[],
    pricing: PricingOptions,
  ): LinePricing[] {
    const canApprove = pricing.ctx.permissions.has('quotation.discount_approve');
    const kept = new Map<string, { low: Prisma.Decimal; high: Prisma.Decimal }>();
    for (const line of pricing.existing ?? []) {
      if (!line.productId || new Prisma.Decimal(line.quantity).isZero()) continue;
      const net = new Prisma.Decimal(line.taxableValue).div(line.quantity);
      const known = kept.get(line.productId);
      kept.set(line.productId, {
        low: known && known.low.lt(net) ? known.low : net,
        high: known && known.high.gt(net) ? known.high : net,
      });
    }
    const checked = items.flatMap((item, index): LinePricing[] => {
      const suggested = suggestions[index];
      if (!suggested || !item.productId) return [];
      const net = new Prisma.Decimal(lines[index].taxableValue).div(item.quantity);
      const below = suggested.minSellingPrice !== null && net.lt(suggested.minSellingPrice);
      const above = suggested.maxSellingPrice !== null && net.gt(suggested.maxSellingPrice);
      const previous = kept.get(item.productId);
      const alreadyAgreed =
        previous !== undefined && (below ? net.gte(previous.low) : above ? net.lte(previous.high) : true);
      return [
        {
          lineNo: index + 1,
          productId: item.productId,
          suggested,
          netUnitPrice: net.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2),
          status: below ? 'below_minimum' : above ? 'above_maximum' : 'ok',
          needsApproval: (below || above) && !alreadyAgreed && !canApprove,
        },
      ];
    });
    const refused = checked.filter((line) => line.needsApproval);
    if (pricing.mode === 'enforce' && refused.length) {
      throw unprocessable(
        'PRICE_APPROVAL_REQUIRED',
        'A price is outside the allowed range. Ask a sales manager to approve it, or change the price.',
        refused.map((line) => ({
          path: `items.${line.lineNo - 1}.unitPrice`,
          message:
            line.status === 'below_minimum'
              ? `net price ${line.netUnitPrice} is below the minimum selling price ${line.suggested.minSellingPrice}`
              : `net price ${line.netUnitPrice} is above the maximum selling price ${line.suggested.maxSellingPrice}`,
        })),
      );
    }
    return checked;
  }
}
