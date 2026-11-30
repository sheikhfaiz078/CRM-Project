'use server';

import { refresh } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { checkbox, field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';

async function run(work: () => Promise<unknown>, message: string): Promise<ActionState> {
  try {
    await work();
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message };
}

const nullable = (form: FormData, name: string) => field(form, name) ?? null;

export async function saveCompany(_previous: ActionState, form: FormData): Promise<ActionState> {
  const state = field(form, 'stateCode');
  return run(
    () =>
      api('/settings/company', {
        method: 'PATCH',
        body: {
          legalName: field(form, 'legalName'),
          tradeName: nullable(form, 'tradeName'),
          gstin: nullable(form, 'gstin'),
          pan: nullable(form, 'pan'),
          stateCode: state && state !== 'none' ? state : null,
          addressLine1: nullable(form, 'addressLine1'),
          addressLine2: nullable(form, 'addressLine2'),
          city: nullable(form, 'city'),
          pincode: nullable(form, 'pincode'),
          phone: nullable(form, 'phone'),
          email: nullable(form, 'email'),
          website: nullable(form, 'website'),
          signatoryName: nullable(form, 'signatoryName'),
        },
      }),
    'Company details saved',
  );
}

export async function saveBank(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(
    () =>
      api('/settings/company', {
        method: 'PATCH',
        body: {
          bankName: nullable(form, 'bankName'),
          bankAccountName: nullable(form, 'bankAccountName'),
          bankAccountNumber: nullable(form, 'bankAccountNumber'),
          bankIfsc: nullable(form, 'bankIfsc'),
          bankBranch: nullable(form, 'bankBranch'),
          upiId: nullable(form, 'upiId'),
        },
      }),
    'Bank details saved',
  );
}

export async function saveDocuments(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(
    () =>
      api('/settings/company', {
        method: 'PATCH',
        body: {
          quotationPrefix: field(form, 'quotationPrefix'),
          proformaPrefix: field(form, 'proformaPrefix'),
          invoicePrefix: field(form, 'invoicePrefix'),
          creditNotePrefix: field(form, 'creditNotePrefix'),
          debitNotePrefix: field(form, 'debitNotePrefix'),
          receiptPrefix: field(form, 'receiptPrefix'),
          quotationValidityDays: Number(field(form, 'quotationValidityDays') ?? 30),
          invoiceDueDays: Number(field(form, 'invoiceDueDays') ?? 15),
          roundOffTotals: checkbox(form, 'roundOffTotals'),
          brandColor: field(form, 'brandColor'),
          defaultTerms: nullable(form, 'defaultTerms'),
          defaultPaymentTerms: nullable(form, 'defaultPaymentTerms'),
        },
      }),
    'Document settings saved',
  );
}

export async function uploadLogo(_previous: ActionState, form: FormData): Promise<ActionState> {
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: 'Choose a PNG or JPEG file', fieldErrors: { file: 'Choose a file' } };
  }
  const upload = new FormData();
  upload.append('file', file, file.name);
  return run(() => api('/settings/company/logo', { method: 'POST', body: upload }), 'Logo uploaded');
}

export async function removeLogo(): Promise<ActionState> {
  return run(() => api('/settings/company/logo', { method: 'DELETE' }), 'Logo removed');
}
