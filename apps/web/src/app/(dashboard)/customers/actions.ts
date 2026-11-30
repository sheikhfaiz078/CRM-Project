'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { checkbox, field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';

function choice(form: FormData, name: string): string | undefined {
  const value = field(form, name);
  return value === 'none' || value === 'all' ? undefined : value;
}

async function run(work: () => Promise<unknown>, message: string): Promise<ActionState> {
  try {
    await work();
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message };
}

/** Customer fields; on edit, an emptied optional field is sent as null so it is cleared. */
function customerFields(form: FormData, editing: boolean) {
  const optional = (name: string) => field(form, name) ?? (editing ? null : undefined);
  return {
    name: field(form, 'name'),
    companyName: optional('companyName'),
    customerType: choice(form, 'customerType'),
    mobile: optional('mobile'),
    whatsapp: optional('whatsapp'),
    email: optional('email'),
    gstin: optional('gstin'),
    pan: optional('pan'),
    stateCode: choice(form, 'stateCode') ?? (editing ? null : undefined),
    notes: optional('notes'),
    allowDuplicate: checkbox(form, 'allowDuplicate'),
  };
}

function address(form: FormData, prefix: 'billing' | 'shipping') {
  const line1 = field(form, `${prefix}.line1`);
  if (!line1) return null;
  return {
    type: prefix,
    line1,
    line2: field(form, `${prefix}.line2`) ?? null,
    city: field(form, `${prefix}.city`),
    stateCode: choice(form, `${prefix}.stateCode`),
    pincode: field(form, `${prefix}.pincode`) ?? null,
    isDefault: true,
  };
}

export async function createCustomer(_previous: ActionState, form: FormData): Promise<ActionState> {
  let id: string;
  try {
    const contactName = field(form, 'contact.name');
    const addresses = [address(form, 'billing'), address(form, 'shipping')].filter(Boolean);
    const customer = await api<{ id: string }>('/customers', {
      method: 'POST',
      body: {
        ...customerFields(form, false),
        contacts: contactName
          ? [
              {
                name: contactName,
                designation: field(form, 'contact.designation') ?? null,
                mobile: field(form, 'contact.mobile') ?? null,
                email: field(form, 'contact.email') ?? null,
                isPrimary: true,
              },
            ]
          : undefined,
        addresses: addresses.length ? addresses : undefined,
      },
    });
    id = customer.id;
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/customers/${id}`);
}

export async function updateCustomer(
  id: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await api(`/customers/${id}`, { method: 'PATCH', body: customerFields(form, true) });
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/customers/${id}`);
}

export async function setCustomerActive(id: string, active: boolean) {
  return run(
    () => api(`/customers/${id}/${active ? 'activate' : 'deactivate'}`, { method: 'POST' }),
    active ? 'Customer reactivated' : 'Customer deactivated; existing records are unchanged',
  );
}

export async function saveContact(
  customerId: string,
  contactId: string | null,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const body = {
    name: field(form, 'name'),
    designation: field(form, 'designation') ?? null,
    mobile: field(form, 'mobile') ?? null,
    email: field(form, 'email') ?? null,
    isPrimary: checkbox(form, 'isPrimary'),
  };
  return run(
    () =>
      contactId
        ? api(`/customers/${customerId}/contacts/${contactId}`, { method: 'PATCH', body })
        : api(`/customers/${customerId}/contacts`, { method: 'POST', body }),
    contactId ? 'Contact updated' : 'Contact added',
  );
}

export async function removeContact(customerId: string, contactId: string) {
  return run(
    () => api(`/customers/${customerId}/contacts/${contactId}`, { method: 'DELETE' }),
    'Contact removed',
  );
}

export async function saveAddress(
  customerId: string,
  addressId: string | null,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const body = {
    type: choice(form, 'type'),
    line1: field(form, 'line1'),
    line2: field(form, 'line2') ?? null,
    city: field(form, 'city'),
    stateCode: choice(form, 'stateCode'),
    pincode: field(form, 'pincode') ?? null,
    isDefault: checkbox(form, 'isDefault'),
  };
  return run(
    () =>
      addressId
        ? api(`/customers/${customerId}/addresses/${addressId}`, { method: 'PATCH', body })
        : api(`/customers/${customerId}/addresses`, { method: 'POST', body }),
    addressId ? 'Address updated' : 'Address added',
  );
}

export async function removeAddress(customerId: string, addressId: string) {
  return run(
    () => api(`/customers/${customerId}/addresses/${addressId}`, { method: 'DELETE' }),
    'Address removed',
  );
}

export interface ImportResult {
  mode: 'preview' | 'import';
  total: number;
  valid: number;
  imported: number;
  invalid: number;
  duplicates: number;
  unknownColumns: string[];
  rows: {
    line: number;
    name: string;
    status: 'valid' | 'invalid' | 'duplicate' | 'imported';
    messages: string[];
    customerNumber?: string;
  }[];
}

/** Sends the chosen CSV file to the API, as a preview (nothing saved) or as the real import. */
export async function importCustomers(
  _previous: ActionState,
  form: FormData,
): Promise<ActionState & { result?: ImportResult }> {
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: 'Choose a CSV file first.', fieldErrors: { file: 'Choose a CSV file' } };
  }
  if (file.size > 2_000_000) {
    return { ok: false, message: 'The file is larger than 2 MB.', fieldErrors: { file: 'At most 2 MB' } };
  }
  const mode = field(form, 'mode') === 'import' ? 'import' : 'preview';
  try {
    const result = await api<ImportResult>('/customers/import', {
      method: 'POST',
      body: { csv: await file.text(), mode },
    });
    if (mode === 'import') refresh();
    return {
      ok: true,
      message:
        mode === 'import'
          ? `${result.imported} ${result.imported === 1 ? 'customer' : 'customers'} imported`
          : `${result.valid} of ${result.total} rows can be imported`,
      result,
    };
  } catch (error) {
    return toActionState(error);
  }
}
