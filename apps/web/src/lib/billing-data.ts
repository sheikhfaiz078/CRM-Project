import 'server-only';
import type { BuilderInitial } from '@/components/billing/document-builder';
import { api, ApiError } from './api';
import type { CustomerOption, DocumentItem, GstReference } from './billing';
import { formatQuantity } from './format';

export function loadReference() {
  return api<GstReference>('/reference/gst');
}

export async function loadCustomer(id: string | undefined | null): Promise<CustomerOption | null> {
  if (!id) return null;
  try {
    return await api<CustomerOption>(`/customers/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Saved document lines back into editable builder lines. */
export function builderLines(items: DocumentItem[]) {
  return items.map((item) => ({
    productId: item.productId,
    itemType: item.itemType,
    description: item.description,
    hsnCode: item.hsnCode ?? '',
    unit: item.unit,
    quantity: formatQuantity(item.quantity),
    unitPrice: item.unitPrice,
    discountType: item.discountType,
    discountValue: formatQuantity(item.discountValue),
    gstRate: formatQuantity(item.gstRate),
    cessRate: formatQuantity(item.cessRate),
  }));
}

export function emptyInitial(customer: CustomerOption | null): BuilderInitial {
  return {
    id: null,
    customer,
    placeOfSupplyState: null,
    items: [],
    overallDiscountType: 'amount',
    overallDiscountValue: '0',
    terms: '',
    notes: '',
  };
}

/** "2026-11-27T00:00:00.000Z" (a date column) → "2026-11-27". */
export function dateValue(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : '';
}
