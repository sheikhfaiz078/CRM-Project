'use server';

import { refresh } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { checkbox, field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';
import type { ResolvedPrice } from '@/lib/billing';

async function run(work: () => Promise<unknown>, message: string): Promise<ActionState> {
  try {
    await work();
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message };
}

/** Minimum and maximum selling price (pricing.manage); the list price only with product.manage. */
export async function savePriceLimits(
  productId: string,
  canEditListPrice: boolean,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  return run(
    () =>
      api(`/products/${productId}`, {
        method: 'PATCH',
        body: {
          ...(canEditListPrice ? { sellingPrice: field(form, 'sellingPrice') } : {}),
          minSellingPrice: field(form, 'minSellingPrice') ?? null,
          maxSellingPrice: field(form, 'maxSellingPrice') ?? null,
        },
      }),
    'Prices saved',
  );
}

/** Rule fields; an emptied optional field is sent as null so an edit clears it. */
function ruleFields(form: FormData) {
  const scope = field(form, 'scope');
  const audience = field(form, 'audience');
  const kind = field(form, 'kind');
  const amount = field(form, 'amount');
  return {
    name: field(form, 'name'),
    productId: scope === 'product' ? (field(form, 'productId') ?? '') : null,
    categoryId: scope === 'category' ? (field(form, 'categoryId') ?? '') : null,
    customerId: audience === 'customer' ? (field(form, 'customerId') ?? '') : null,
    customerType: audience === 'type' ? (field(form, 'customerType') ?? '') : null,
    minQuantity: field(form, 'minQuantity') ?? '1',
    maxQuantity: field(form, 'maxQuantity') ?? null,
    price: kind === 'price' ? (amount ?? '') : null,
    discountPercent: kind === 'discount' ? (amount ?? '') : null,
    isPromotion: checkbox(form, 'isPromotion'),
    startsOn: field(form, 'startsOn') ?? null,
    endsOn: field(form, 'endsOn') ?? null,
    isActive: checkbox(form, 'isActive'),
  };
}

export async function createPriceRule(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(() => api('/price-rules', { method: 'POST', body: ruleFields(form) }), 'Pricing rule added');
}

export async function updatePriceRule(
  id: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  return run(
    () => api(`/price-rules/${id}`, { method: 'PATCH', body: ruleFields(form) }),
    'Pricing rule saved',
  );
}

export async function deletePriceRule(id: string): Promise<ActionState> {
  return run(() => api(`/price-rules/${id}`, { method: 'DELETE' }), 'Pricing rule deleted');
}

export async function setPriceRuleActive(id: string, isActive: boolean): Promise<ActionState> {
  return run(
    () => api(`/price-rules/${id}`, { method: 'PATCH', body: { isActive } }),
    isActive ? 'Pricing rule switched on' : 'Pricing rule switched off',
  );
}

/** The price a quotation would get, with the reason (nothing is saved). */
export async function checkPrice(input: {
  productId: string;
  customerId?: string;
  quantity: string;
  date?: string;
}): Promise<{ ok: true; price: ResolvedPrice } | ActionState> {
  try {
    const price = await api<ResolvedPrice>('/pricing/resolve', {
      query: {
        productId: input.productId,
        customerId: input.customerId || undefined,
        quantity: input.quantity || '1',
        date: input.date || undefined,
      },
    });
    return { ok: true, price };
  } catch (error) {
    return toActionState(error);
  }
}
