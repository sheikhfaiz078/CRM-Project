/** Shapes of the product catalogue and billing API responses (see docs/platform/API.md). */

export interface GstReference {
  states: { code: string; name: string }[];
  units: { code: string; name: string }[];
  gstRates: string[];
}

export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  _count?: { products: number };
}

export interface AttributeDefinition {
  id: string;
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean';
  options: string[];
  unit: string | null;
  isRequired: boolean;
  sortOrder: number;
}

export interface ProductFile {
  id: string;
  kind: 'image' | 'document';
  title: string | null;
  sortOrder: number;
  createdAt: string;
  file: { id: string; fileName: string; contentType: string; byteSize: number; createdAt: string };
}

export interface ProductListItem {
  id: string;
  sku: string;
  productCode: string | null;
  name: string;
  unit: string;
  sellingPrice: string;
  purchasePrice?: string | null;
  minSellingPrice: string | null;
  maxSellingPrice: string | null;
  gstRate: string;
  cessRate: string;
  hsnCode: string | null;
  stockQuantity: string | null;
  isActive: boolean;
  category: { id: string; name: string } | null;
  imageId: string | null;
  customAttributes: Record<string, string | number | boolean>;
  updatedAt: string;
}

export interface Specification {
  id: string;
  attribute: string;
  value: string;
  unit: string | null;
  sortOrder: number;
}

export interface Product extends Omit<ProductListItem, 'imageId' | 'category'> {
  description: string | null;
  categoryId: string | null;
  category: { id: string; name: string; parentId: string | null } | null;
  specifications: Specification[];
  files: ProductFile[];
  createdAt: string;
}

export type ItemType = 'product' | 'charge' | 'optional';
export type DiscountType = 'percent' | 'amount';
export type SupplyType = 'intra' | 'inter';

export interface DocumentItem {
  id: string;
  lineNo: number;
  productId: string | null;
  itemType: ItemType;
  description: string;
  hsnCode: string | null;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountType: DiscountType;
  discountValue: string;
  discountAmount: string;
  taxableValue: string;
  gstRate: string;
  cessRate: string;
  cgst: string;
  sgst: string;
  igst: string;
  cess: string;
  lineTotal: string;
}

export interface DocumentTotals {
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
}

interface BillingDocument extends DocumentTotals {
  id: string;
  customerId: string;
  customer: { id: string; customerNumber: string; name: string; gstin: string | null };
  placeOfSupplyState: string;
  supplyType: SupplyType;
  overallDiscountType: DiscountType;
  overallDiscountValue: string;
  terms: string | null;
  notes: string | null;
  items: DocumentItem[];
  createdAt: string;
  updatedAt: string;
}

export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired' | 'revised';

export interface QuotationDetail extends BillingDocument {
  quotationNumber: string;
  revision: number;
  previousRevisionId: string | null;
  status: QuotationStatus;
  quotationDate: string;
  validUntil: string;
  paymentTerms: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  lead: { id: string; leadNumber: string; contactName: string } | null;
  owner: { id: string; name: string } | null;
  isExpired?: boolean;
}

export type ProformaStatus = 'draft' | 'issued' | 'converted' | 'cancelled';

export interface ProformaDetail extends BillingDocument {
  proformaNumber: string | null;
  financialYear: string | null;
  status: ProformaStatus;
  proformaDate: string;
  validUntil: string | null;
  issuedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  quotation: { id: string; quotationNumber: string; revision: number } | null;
  payments: { id: string; receiptNumber: string; amount: string; paidOn: string }[];
}

export type InvoiceStatus = 'draft' | 'issued' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface InvoiceNoteRef {
  id: string;
  noteType: 'credit' | 'debit';
  noteNumber: string;
  noteDate: string;
  reason: string;
  status: 'issued' | 'cancelled';
  grandTotal: string;
}

export interface TaxInvoiceDetail extends BillingDocument {
  invoiceNumber: string | null;
  financialYear: string | null;
  status: InvoiceStatus;
  invoiceDate: string | null;
  dueDate: string | null;
  customerGstin: string | null;
  amountInWords: string | null;
  amountPaid: string;
  creditTotal: string;
  debitTotal: string;
  netTotal: string;
  balanceDue: string;
  isOverdue: boolean;
  paymentStatus: PaymentStatus;
  issuedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  irn: string | null;
  quotation: { id: string; quotationNumber: string; revision: number } | null;
  proformaInvoice: { id: string; proformaNumber: string | null } | null;
  payments: {
    id: string;
    receiptNumber: string;
    amount: string;
    paidOn: string;
    method: string;
    status: string;
  }[];
  gstNotes: InvoiceNoteRef[];
}

export interface GstNote {
  id: string;
  noteType: 'credit' | 'debit';
  noteNumber: string;
  noteDate: string;
  reason: string;
  reasonText: string | null;
  status: 'issued' | 'cancelled';
  supplyType: SupplyType;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  cessTotal: string;
  grandTotal: string;
  cancelReason: string | null;
  customer: { id: string; customerNumber: string; name: string };
  taxInvoice: { id: string; invoiceNumber: string | null; invoiceDate: string | null };
  createdAt: string;
}

/** A pricing rule: special price or discount for products/categories, customers/types, quantities and dates. */
export interface PriceRule {
  id: string;
  name: string;
  productId: string | null;
  categoryId: string | null;
  customerId: string | null;
  customerType: string | null;
  minQuantity: string;
  maxQuantity: string | null;
  price: string | null;
  discountPercent: string | null;
  isPromotion: boolean;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  product: { id: string; name: string; sku: string } | null;
  category: { id: string; name: string } | null;
  customer: { id: string; name: string; customerNumber: string } | null;
  createdBy: { id: string; name: string } | null;
}

/** One change of a product price or pricing rule (from the audit log). */
export interface PriceHistoryEntry {
  id: string;
  at: string;
  by: { id: string; name: string } | null;
  action: string;
  productId: string | null;
  productName: string | null;
  changes: { field: string; from: string | null; to: string | null }[];
  rule: { name: string; price: string | null; discountPercent: string | null } | null;
}

/** The price the pricing rules give for a product, customer, quantity and date. */
export interface ResolvedPrice {
  productId: string;
  listPrice: string;
  unitPrice: string;
  discountPercent: string;
  rule: { id: string; name: string; isPromotion: boolean } | null;
  reason: string;
  minSellingPrice: string | null;
  maxSellingPrice: string | null;
  gstRate: string;
}

/** How a catalogue line compares with the product's pricing. */
export interface LinePricing {
  lineNo: number;
  productId: string;
  suggested: ResolvedPrice;
  netUnitPrice: string;
  status: 'ok' | 'below_minimum' | 'above_maximum';
  needsApproval: boolean;
}

export interface PreviewResult {
  placeOfSupplyState: string;
  supplyType: SupplyType;
  totals: DocumentTotals & { taxTotal: string };
  items: Omit<DocumentItem, 'id'>[];
  pricing?: LinePricing[];
}

export interface CustomerOption {
  id: string;
  customerNumber: string;
  name: string;
  companyName: string | null;
  gstin: string | null;
  stateCode: string | null;
  email: string | null;
  mobileE164: string | null;
}

export interface CompanySettings {
  legalName: string;
  tradeName: string | null;
  gstin: string | null;
  pan: string | null;
  stateCode: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  bankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankBranch: string | null;
  upiId: string | null;
  quotationPrefix: string;
  proformaPrefix: string;
  invoicePrefix: string;
  receiptPrefix: string;
  creditNotePrefix: string;
  debitNotePrefix: string;
  quotationValidityDays: number;
  invoiceDueDays: number;
  defaultTerms: string | null;
  defaultPaymentTerms: string | null;
  roundOffTotals: boolean;
  brandColor: string;
  signatoryName: string | null;
  logoFileId: string | null;
}

export interface ReadinessCheck {
  key: string;
  label: string;
  status: 'ok' | 'missing' | 'warning' | 'info';
  message: string;
}

export const QUOTATION_STATUS_LABELS: Record<QuotationStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  rejected: 'Rejected',
  expired: 'Expired',
  revised: 'Revised',
};

export const PROFORMA_STATUS_LABELS: Record<ProformaStatus, string> = {
  draft: 'Draft',
  issued: 'Issued',
  converted: 'Invoiced',
  cancelled: 'Cancelled',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  issued: 'Issued',
  cancelled: 'Cancelled',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Unpaid',
  partial: 'Part paid',
  paid: 'Paid',
};

export const NOTE_REASON_LABELS: Record<string, string> = {
  goods_returned: 'Goods returned',
  price_reduction: 'Price reduction',
  discount_after_sale: 'Discount after sale',
  deficiency_in_service: 'Deficiency in service',
  price_increase: 'Price increase',
  additional_quantity: 'Additional quantity',
  correction: 'Correction of invoice',
  other: 'Other',
};

export const CREDIT_REASONS = [
  'goods_returned',
  'price_reduction',
  'discount_after_sale',
  'deficiency_in_service',
  'correction',
  'other',
];
export const DEBIT_REASONS = ['price_increase', 'additional_quantity', 'correction', 'other'];

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Bank transfer',
  upi: 'UPI',
  cheque: 'Cheque',
  cash: 'Cash',
  card: 'Card',
  other: 'Other',
};

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  product: 'Item',
  charge: 'Charge',
  optional: 'Optional',
};

export type DocumentKind = 'quotation' | 'proforma' | 'invoice';

/** API base path and PDF path segment for each billing document. */
export const DOCUMENT_PATHS = {
  quotation: { api: '/quotations', web: '/quotations' },
  proforma: { api: '/proforma-invoices', web: '/proforma-invoices' },
  invoice: { api: '/tax-invoices', web: '/tax-invoices' },
} as const;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
