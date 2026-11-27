import { Injectable } from '@nestjs/common';
import type { CompanySettings, Customer, CustomerAddress, Prisma } from '@crm/db';
import { z } from 'zod';
import { notFound, unprocessable } from '../../common/errors';
import { hsnCode } from '../../common/india';
import { money, optionalText, quantity, rate, stateCode } from '../../common/schemas';
import type { Tx } from '../../prisma/tenant-db.service';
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
  gstRate: rate.optional(),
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
 * Resolves product defaults, determines the place of supply and supply type, and computes every
 * line and total with the GST engine. Nothing is trusted from the client except quantities,
 * prices and discounts it is allowed to set.
 */
@Injectable()
export class DocumentBuilder {
  async build(
    tx: Tx,
    organizationId: string,
    input: Pick<
      DocumentInput,
      'customerId' | 'placeOfSupplyState' | 'items' | 'overallDiscountType' | 'overallDiscountValue'
    >,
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

    const resolved = input.items.map((item, index) => {
      const product = item.productId ? products.get(item.productId) : undefined;
      if (item.productId && !product) {
        throw unprocessable('INVALID_PRODUCT', 'A product on this document does not exist', [
          { path: `items.${index}.productId`, message: 'product not found' },
        ]);
      }
      const missing = (field: string) =>
        unprocessable('ITEM_INCOMPLETE', `Line ${index + 1} needs a ${field} (or a productId)`, [
          { path: `items.${index}.${field}`, message: 'is required' },
        ]);
      const description = item.description ?? product?.name;
      const unitPrice = item.unitPrice ?? product?.sellingPrice.toString();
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

    const { taxTotal, ...totals } = result.totals;
    return {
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
}
