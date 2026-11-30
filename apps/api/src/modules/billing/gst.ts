/**
 * Server-side, authoritative GST calculator (ported from the PHP CRM's tested Gst service).
 *
 * Rules
 * - Prices exclude GST. All arithmetic is done in integer paise (BigInt) - never floating point.
 * - Discounts reduce the taxable value: the line discount first, then an overall discount
 *   allocated pro rata across product lines (the last line takes the rounding remainder).
 * - Intra-state supply (place of supply = supplier state): CGST + SGST at half the rate each.
 *   Inter-state supply, exports and SEZ: IGST at the full rate.
 * - Charge lines (transport, installation...) are taxable at their own rate and take no discount.
 * - Optional lines are calculated for display but excluded from every total.
 * - Compensation cess, when set, is charged on the taxable value of the line.
 * - Amounts round half up to the paisa per line; the grand total is optionally rounded to the rupee.
 *
 * GST rates and rules change: a qualified accountant must review this before production use.
 */

export type ItemKind = 'product' | 'charge' | 'optional';
export type DiscountKind = 'percent' | 'amount';
export type SupplyKind = 'intra' | 'inter';

export interface GstLineInput {
  itemType: ItemKind;
  /** Up to 3 decimals. */
  quantity: string;
  /** Rupees, up to 2 decimals. */
  unitPrice: string;
  discountType: DiscountKind;
  discountValue: string;
  /** Percent, up to 2 decimals. */
  gstRate: string;
  cessRate: string;
}

export interface GstInput {
  lines: GstLineInput[];
  supplyType: SupplyKind;
  overallDiscountType: DiscountKind;
  overallDiscountValue: string;
  roundOff: boolean;
}

export interface GstLineResult {
  grossAmount: string;
  discountAmount: string;
  taxableValue: string;
  cgst: string;
  sgst: string;
  igst: string;
  cess: string;
  lineTotal: string;
}

export interface GstTotals {
  subtotal: string;
  discountTotal: string;
  chargesTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  cessTotal: string;
  taxTotal: string;
  roundOff: string;
  grandTotal: string;
}

export interface GstResult {
  lines: GstLineResult[];
  totals: GstTotals;
}

export class GstInputError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message);
  }
}

/** "12.5" with 2 decimals → 1250n. Input is already validated as a non-negative decimal string. */
export function toUnits(value: string, decimals: number): bigint {
  const [whole, fraction = ''] = value.trim().split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > decimals) {
    throw new GstInputError(`"${value}" is not a number with at most ${decimals} decimals`, '');
  }
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}

/** 12345n → "123.45"; -1n → "-0.01". */
export function paiseToString(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const rupees = abs / 100n;
  const rest = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${rupees}.${rest}`;
}

/** Division rounding half away from zero. */
function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const result = (n * 2n + d) / (2n * d);
  return negative ? -result : result;
}

const min = (...values: bigint[]) => values.reduce((a, b) => (b < a ? b : a));

export function supplyTypeFor(supplierStateCode: string, placeOfSupplyStateCode: string): SupplyKind {
  return supplierStateCode.padStart(2, '0') === placeOfSupplyStateCode.padStart(2, '0') ? 'intra' : 'inter';
}

export function calculateGst(input: GstInput): GstResult {
  interface Work {
    line: GstLineInput;
    gross: bigint;
    discount: bigint;
    net: bigint;
    allocated: bigint;
  }

  const work: Work[] = input.lines.map((line, index) => {
    const path = `items.${index}`;
    const quantityMilli = toUnits(line.quantity, 3);
    const price = toUnits(line.unitPrice, 2);
    const rate = toUnits(line.gstRate, 2);
    const cess = toUnits(line.cessRate, 2);
    if (quantityMilli <= 0n)
      throw new GstInputError('Quantity must be greater than zero', `${path}.quantity`);
    if (rate > 10_000n) throw new GstInputError('GST rate cannot exceed 100%', `${path}.gstRate`);
    if (cess > 10_000n) throw new GstInputError('Cess rate cannot exceed 100%', `${path}.cessRate`);

    const gross = divRound(price * quantityMilli, 1000n);
    let discount = 0n;
    const discountValue = toUnits(line.discountValue, 2);
    if (line.itemType === 'charge') {
      if (discountValue > 0n)
        throw new GstInputError('Charges cannot be discounted', `${path}.discountValue`);
    } else if (line.discountType === 'percent') {
      if (discountValue > 10_000n)
        throw new GstInputError('Discount cannot exceed 100%', `${path}.discountValue`);
      discount = divRound(gross * discountValue, 10_000n);
    } else {
      if (discountValue > gross)
        throw new GstInputError('Discount cannot exceed the line amount', `${path}.discountValue`);
      discount = discountValue;
    }
    return { line, gross, discount, net: gross - discount, allocated: 0n };
  });

  // Overall discount, allocated pro rata to product lines only.
  const products = work.filter((w) => w.line.itemType === 'product' && w.net > 0n);
  const base = products.reduce((sum, w) => sum + w.net, 0n);
  const overallValue = toUnits(input.overallDiscountValue, 2);
  if (overallValue > 0n) {
    if (base === 0n) {
      throw new GstInputError('An overall discount needs at least one product line', 'overallDiscountValue');
    }
    let overall: bigint;
    if (input.overallDiscountType === 'percent') {
      if (overallValue > 10_000n)
        throw new GstInputError('Discount cannot exceed 100%', 'overallDiscountValue');
      overall = divRound(base * overallValue, 10_000n);
    } else {
      if (overallValue > base)
        throw new GstInputError('Discount cannot exceed the product total', 'overallDiscountValue');
      overall = overallValue;
    }
    let remaining = overall;
    products.forEach((w, index) => {
      const share = index === products.length - 1 ? remaining : divRound(overall * w.net, base);
      w.allocated = min(share, w.net, remaining);
      remaining -= w.allocated;
    });
  }

  const totals = {
    subtotal: 0n,
    discount: 0n,
    charges: 0n,
    taxable: 0n,
    cgst: 0n,
    sgst: 0n,
    igst: 0n,
    cess: 0n,
  };
  const lines = work.map((w) => {
    const taxable = w.net - w.allocated;
    const rate = toUnits(w.line.gstRate, 2);
    let cgst = 0n;
    let sgst = 0n;
    let igst = 0n;
    if (input.supplyType === 'intra') {
      cgst = divRound(taxable * rate, 20_000n);
      sgst = cgst;
    } else {
      igst = divRound(taxable * rate, 10_000n);
    }
    const cess = divRound(taxable * toUnits(w.line.cessRate, 2), 10_000n);

    if (w.line.itemType !== 'optional') {
      if (w.line.itemType === 'product') {
        totals.subtotal += w.gross;
        totals.discount += w.discount + w.allocated;
      } else {
        totals.charges += taxable;
      }
      totals.taxable += taxable;
      totals.cgst += cgst;
      totals.sgst += sgst;
      totals.igst += igst;
      totals.cess += cess;
    }
    return {
      grossAmount: paiseToString(w.gross),
      discountAmount: paiseToString(w.discount + w.allocated),
      taxableValue: paiseToString(taxable),
      cgst: paiseToString(cgst),
      sgst: paiseToString(sgst),
      igst: paiseToString(igst),
      cess: paiseToString(cess),
      lineTotal: paiseToString(taxable + cgst + sgst + igst + cess),
    };
  });

  const tax = totals.cgst + totals.sgst + totals.igst + totals.cess;
  const beforeRounding = totals.taxable + tax;
  const grand = input.roundOff ? divRound(beforeRounding, 100n) * 100n : beforeRounding;
  return {
    lines,
    totals: {
      subtotal: paiseToString(totals.subtotal),
      discountTotal: paiseToString(totals.discount),
      chargesTotal: paiseToString(totals.charges),
      taxableTotal: paiseToString(totals.taxable),
      cgstTotal: paiseToString(totals.cgst),
      sgstTotal: paiseToString(totals.sgst),
      igstTotal: paiseToString(totals.igst),
      cessTotal: paiseToString(totals.cess),
      taxTotal: paiseToString(tax),
      roundOff: paiseToString(grand - beforeRounding),
      grandTotal: paiseToString(grand),
    },
  };
}

export interface AdjustmentLineInput {
  /** Rupees, up to 2 decimals: the change in taxable value for this line. */
  taxableValue: string;
  gstRate: string;
  cessRate: string;
}

export interface AdjustmentResult {
  lines: Omit<GstLineResult, 'grossAmount' | 'discountAmount'>[];
  totals: Omit<GstTotals, 'subtotal' | 'discountTotal' | 'chargesTotal'>;
}

/**
 * Tax on a credit or debit note. Each line carries the taxable value being reduced or added at the
 * rate of the invoice line it adjusts; the split (CGST + SGST or IGST) follows the original
 * invoice's supply type. Same rounding rules as calculateGst.
 */
export function calculateAdjustment(
  lines: AdjustmentLineInput[],
  supplyType: SupplyKind,
  roundOff: boolean,
): AdjustmentResult {
  const totals = { taxable: 0n, cgst: 0n, sgst: 0n, igst: 0n, cess: 0n };
  const results = lines.map((line, index) => {
    const taxable = toUnits(line.taxableValue, 2);
    if (taxable <= 0n) {
      throw new GstInputError('The amount must be greater than zero', `items.${index}.taxableValue`);
    }
    const rate = toUnits(line.gstRate, 2);
    let cgst = 0n;
    let sgst = 0n;
    let igst = 0n;
    if (supplyType === 'intra') {
      cgst = divRound(taxable * rate, 20_000n);
      sgst = cgst;
    } else {
      igst = divRound(taxable * rate, 10_000n);
    }
    const cess = divRound(taxable * toUnits(line.cessRate, 2), 10_000n);
    totals.taxable += taxable;
    totals.cgst += cgst;
    totals.sgst += sgst;
    totals.igst += igst;
    totals.cess += cess;
    return {
      taxableValue: paiseToString(taxable),
      cgst: paiseToString(cgst),
      sgst: paiseToString(sgst),
      igst: paiseToString(igst),
      cess: paiseToString(cess),
      lineTotal: paiseToString(taxable + cgst + sgst + igst + cess),
    };
  });
  const tax = totals.cgst + totals.sgst + totals.igst + totals.cess;
  const beforeRounding = totals.taxable + tax;
  const grand = roundOff ? divRound(beforeRounding, 100n) * 100n : beforeRounding;
  return {
    lines: results,
    totals: {
      taxableTotal: paiseToString(totals.taxable),
      cgstTotal: paiseToString(totals.cgst),
      sgstTotal: paiseToString(totals.sgst),
      igstTotal: paiseToString(totals.igst),
      cessTotal: paiseToString(totals.cess),
      taxTotal: paiseToString(tax),
      roundOff: paiseToString(grand - beforeRounding),
      grandTotal: paiseToString(grand),
    },
  };
}

/** Exact decimal arithmetic on 2-decimal rupee strings (never floating point). */
export const rupees = {
  add: (...values: string[]) => paiseToString(values.reduce((sum, value) => sum + toSignedPaise(value), 0n)),
  sub: (a: string, b: string) => paiseToString(toSignedPaise(a) - toSignedPaise(b)),
  cmp: (a: string, b: string) => {
    const difference = toSignedPaise(a) - toSignedPaise(b);
    return difference === 0n ? 0 : difference < 0n ? -1 : 1;
  },
};

function toSignedPaise(value: string): bigint {
  const trimmed = value.trim();
  return trimmed.startsWith('-') ? -toUnits(trimmed.slice(1), 2) : toUnits(trimmed, 2);
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
}

/** Indian numbering system (lakh, crore). */
function words(n: number): string {
  if (n === 0) {
    return 'Zero';
  }
  const parts: string[] = [];
  for (const [divisor, label] of [
    [10_000_000, 'Crore'],
    [100_000, 'Lakh'],
    [1000, 'Thousand'],
    [100, 'Hundred'],
  ] as const) {
    if (n >= divisor) {
      const quotient = Math.floor(n / divisor);
      parts.push(`${quotient >= 100 ? words(quotient) : twoDigits(quotient)} ${label}`);
      n %= divisor;
    }
  }
  if (n > 0) {
    parts.push(twoDigits(n));
  }
  return parts.join(' ');
}

/** "118.50" → "One Hundred Eighteen Rupees and Fifty Paise Only". */
export function amountInWords(amount: string): string {
  const paise = toUnits(amount, 2);
  const rupees = Number(paise / 100n);
  const rest = Number(paise % 100n);
  return `${words(rupees)} Rupees${rest > 0 ? ` and ${words(rest)} Paise` : ''} Only`;
}
