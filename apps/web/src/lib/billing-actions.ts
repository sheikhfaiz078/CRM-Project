'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from './action-state';
import { toActionState } from './actions';
import { api } from './api';
import {
  DOCUMENT_PATHS,
  type CustomerOption,
  type DocumentKind,
  type PreviewResult,
  type ProductListItem,
} from './billing';
import type { Page } from './types';

export interface LineInput {
  productId: string | null;
  itemType: 'product' | 'charge' | 'optional';
  description: string;
  hsnCode: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountType: 'percent' | 'amount';
  discountValue: string;
  gstRate: string;
  cessRate: string;
}

export interface DocumentInput {
  customerId: string;
  placeOfSupplyState: string | null;
  items: LineInput[];
  overallDiscountType: 'percent' | 'amount';
  overallDiscountValue: string;
  terms: string;
  notes: string;
  /** Quotations only. */
  paymentTerms?: string;
  quotationDate?: string;
  /** Quotations and proforma invoices. */
  validUntil?: string;
  leadId?: string | null;
}

const blankToUndefined = (value: string | undefined | null) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

function apiItems(items: LineInput[]) {
  return items.map((item) => ({
    productId: item.productId ?? undefined,
    itemType: item.itemType,
    description: blankToUndefined(item.description),
    hsnCode: blankToUndefined(item.hsnCode) ?? null,
    unit: blankToUndefined(item.unit),
    quantity: blankToUndefined(item.quantity) ?? '0',
    unitPrice: blankToUndefined(item.unitPrice),
    discountType: item.discountType,
    discountValue: blankToUndefined(item.discountValue) ?? '0',
    gstRate: blankToUndefined(item.gstRate),
    cessRate: blankToUndefined(item.cessRate) ?? '0',
  }));
}

function apiBody(kind: DocumentKind, input: DocumentInput, editing: boolean) {
  const empty = editing ? null : undefined;
  return {
    customerId: input.customerId,
    placeOfSupplyState: input.placeOfSupplyState ?? undefined,
    items: apiItems(input.items),
    overallDiscountType: input.overallDiscountType,
    overallDiscountValue: blankToUndefined(input.overallDiscountValue) ?? '0',
    terms: blankToUndefined(input.terms) ?? empty,
    notes: blankToUndefined(input.notes) ?? empty,
    ...(kind === 'quotation'
      ? {
          paymentTerms: blankToUndefined(input.paymentTerms) ?? empty,
          quotationDate: blankToUndefined(input.quotationDate),
          validUntil: blankToUndefined(input.validUntil),
          ...(editing ? {} : { leadId: input.leadId ?? undefined }),
        }
      : {}),
    ...(kind === 'proforma' ? { validUntil: blankToUndefined(input.validUntil) } : {}),
  };
}

export async function searchCustomers(q: string): Promise<CustomerOption[]> {
  const page = await api<Page<CustomerOption>>('/customers', {
    // Deactivated customers cannot start new quotations or invoices.
    query: { q: q.trim() || undefined, status: 'active', pageSize: 15 },
  });
  return page.data;
}

export async function searchProducts(q: string): Promise<ProductListItem[]> {
  const page = await api<Page<ProductListItem>>('/products', {
    query: { q: q.trim() || undefined, isActive: 'true', pageSize: 20 },
  });
  return page.data;
}

export interface QuickCustomer {
  name: string;
  companyName: string;
  mobile: string;
  email: string;
  gstin: string;
  stateCode: string;
  line1: string;
  city: string;
  pincode: string;
}

/** Creates a customer from the builder (with a billing address when given). */
export async function createQuickCustomer(
  input: QuickCustomer,
): Promise<{ ok: true; customer: CustomerOption } | ActionState> {
  try {
    const customer = await api<CustomerOption>('/customers', {
      method: 'POST',
      body: {
        name: blankToUndefined(input.name),
        companyName: blankToUndefined(input.companyName),
        mobile: blankToUndefined(input.mobile),
        email: blankToUndefined(input.email),
        gstin: blankToUndefined(input.gstin),
        stateCode: blankToUndefined(input.stateCode),
        customerType: input.gstin.trim() ? 'b2b' : 'b2c',
        addresses: input.line1.trim()
          ? [
              {
                type: 'billing',
                line1: input.line1.trim(),
                city: input.city.trim(),
                stateCode: input.stateCode,
                pincode: blankToUndefined(input.pincode),
                isDefault: true,
              },
            ]
          : undefined,
      },
    });
    return { ok: true, customer };
  } catch (error) {
    return toActionState(error);
  }
}

/** Server-side GST calculation of the document as it stands (nothing is saved). */
export async function previewDocument(
  kind: DocumentKind,
  input: DocumentInput,
): Promise<{ ok: true; preview: PreviewResult } | ActionState> {
  try {
    const body = apiBody(kind, input, false);
    const preview = await api<PreviewResult>(`${DOCUMENT_PATHS[kind].api}/preview`, {
      method: 'POST',
      body: {
        customerId: body.customerId,
        placeOfSupplyState: body.placeOfSupplyState,
        items: body.items,
        overallDiscountType: body.overallDiscountType,
        overallDiscountValue: body.overallDiscountValue,
      },
    });
    return { ok: true, preview };
  } catch (error) {
    return toActionState(error);
  }
}

export async function saveDocument(
  kind: DocumentKind,
  id: string | null,
  input: DocumentInput,
): Promise<ActionState> {
  let target: string;
  try {
    const path = DOCUMENT_PATHS[kind].api;
    const saved = await api<{ id: string }>(id ? `${path}/${id}` : path, {
      method: id ? 'PATCH' : 'POST',
      body: apiBody(kind, input, Boolean(id)),
    });
    target = `${DOCUMENT_PATHS[kind].web}/${saved.id}`;
  } catch (error) {
    return toActionState(error);
  }
  redirect(target);
}

const MESSAGES: Record<string, string> = {
  send: 'Marked as sent',
  accept: 'Quotation accepted',
  reject: 'Quotation rejected',
  expire: 'Quotation marked as expired',
  issue: 'Issued',
  cancel: 'Cancelled',
};

/** Status changes such as send, accept, issue or cancel. */
export async function documentAction(
  kind: DocumentKind,
  id: string,
  action: 'send' | 'accept' | 'reject' | 'expire' | 'issue' | 'cancel',
  body?: Record<string, unknown>,
): Promise<ActionState> {
  try {
    await api(`${DOCUMENT_PATHS[kind].api}/${id}/${action}`, { method: 'POST', body: body ?? {} });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: MESSAGES[action] };
}

/** Reject or cancel with a reason (bound with kind, id and action; the dialog passes the reason). */
export async function documentActionWithReason(
  kind: DocumentKind,
  id: string,
  action: 'reject' | 'cancel',
  reason: string,
): Promise<ActionState> {
  return documentAction(kind, id, action, { reason });
}

/** Revisions and conversions create a new document and open it. */
export async function createFrom(
  kind: DocumentKind,
  id: string,
  action: 'revise' | 'convert-to-proforma' | 'convert-to-invoice',
): Promise<ActionState> {
  let target: string;
  try {
    const created = await api<{ id: string }>(`${DOCUMENT_PATHS[kind].api}/${id}/${action}`, {
      method: 'POST',
    });
    const destination: DocumentKind =
      action === 'revise' ? 'quotation' : action === 'convert-to-proforma' ? 'proforma' : 'invoice';
    target = `${DOCUMENT_PATHS[destination].web}/${created.id}`;
  } catch (error) {
    return toActionState(error);
  }
  redirect(target);
}

export async function deleteDraft(kind: DocumentKind, id: string): Promise<ActionState> {
  try {
    await api(`${DOCUMENT_PATHS[kind].api}/${id}`, { method: 'DELETE' });
  } catch (error) {
    return toActionState(error);
  }
  redirect(DOCUMENT_PATHS[kind].web);
}

export type SendableDocument =
  'quotation' | 'proforma_invoice' | 'tax_invoice' | 'credit_note' | 'debit_note';

export async function emailDocument(
  documentType: SendableDocument,
  documentId: string,
  input: { to: string; cc: string; message: string },
): Promise<ActionState> {
  const list = (value: string) =>
    value
      .split(/[,;\s]+/)
      .map((address) => address.trim())
      .filter(Boolean);
  try {
    await api('/emails/documents', {
      method: 'POST',
      body: {
        documentType,
        documentId,
        to: list(input.to).length ? list(input.to) : undefined,
        cc: list(input.cc),
        message: blankToUndefined(input.message),
      },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'E-mail sent with the PDF attached' };
}

export async function whatsappDocument(
  documentType: SendableDocument,
  documentId: string,
  input: {
    phone: string;
    caption: string;
    template?: { name: string; language: string; bodyParameters: string[] };
  },
): Promise<ActionState> {
  let message: { status: string };
  try {
    message = await api<{ status: string }>('/whatsapp/documents', {
      method: 'POST',
      body: {
        documentType,
        documentId,
        phone: blankToUndefined(input.phone),
        caption: blankToUndefined(input.caption),
        template: input.template,
      },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  // Only reported as sent once Meta accepted it; temporary Meta problems are retried automatically.
  return message.status === 'queued'
    ? {
        ok: true,
        code: 'QUEUED',
        message: 'Meta is temporarily unavailable, so the document is queued and will be sent automatically.',
      }
    : { ok: true, message: 'Sent on WhatsApp' };
}

export async function recordPayment(input: {
  taxInvoiceId?: string;
  proformaInvoiceId?: string;
  amount: string;
  paidOn: string;
  method: string;
  reference: string;
  notes: string;
}): Promise<ActionState> {
  try {
    await api('/payments', {
      method: 'POST',
      body: {
        taxInvoiceId: input.taxInvoiceId,
        proformaInvoiceId: input.proformaInvoiceId,
        amount: input.amount.trim(),
        paidOn: input.paidOn,
        method: input.method,
        reference: blankToUndefined(input.reference),
        notes: blankToUndefined(input.notes),
      },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'Payment recorded' };
}

export async function voidPayment(paymentId: string, reason: string): Promise<ActionState> {
  try {
    await api(`/payments/${paymentId}/void`, { method: 'POST', body: { reason } });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'Payment voided' };
}

export async function issueNote(
  type: 'credit' | 'debit',
  input: {
    taxInvoiceId: string;
    noteDate: string;
    reason: string;
    reasonText: string;
    items: { invoiceItemId: string; taxableValue: string; quantity: string }[];
  },
): Promise<ActionState> {
  try {
    await api(type === 'credit' ? '/credit-notes' : '/debit-notes', {
      method: 'POST',
      body: {
        taxInvoiceId: input.taxInvoiceId,
        noteDate: blankToUndefined(input.noteDate),
        reason: input.reason,
        reasonText: blankToUndefined(input.reasonText),
        items: input.items.map((item) => ({
          invoiceItemId: item.invoiceItemId,
          taxableValue: item.taxableValue.trim(),
          quantity: blankToUndefined(item.quantity),
        })),
      },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: type === 'credit' ? 'Credit note issued' : 'Debit note issued' };
}

export async function cancelNote(type: 'credit' | 'debit', id: string, reason: string): Promise<ActionState> {
  try {
    await api(`/${type}-notes/${id}/cancel`, { method: 'POST', body: { reason } });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'Note cancelled' };
}
