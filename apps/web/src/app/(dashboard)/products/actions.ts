'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { checkbox, field, toActionState } from '@/lib/actions';
import { api } from '@/lib/api';
import type { AttributeDefinition } from '@/lib/billing';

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

/** Custom attribute inputs are named "attr.<key>"; empty values clear the attribute. */
function attributeValues(form: FormData, definitions: AttributeDefinition[]) {
  const values: Record<string, string | boolean | null> = {};
  for (const definition of definitions) {
    const name = `attr.${definition.key}`;
    if (definition.type === 'boolean') {
      values[definition.key] = checkbox(form, name);
    } else {
      const value = field(form, name);
      values[definition.key] = value === undefined || value === 'none' ? null : value;
    }
  }
  return values;
}

function productBody(form: FormData, definitions: AttributeDefinition[], editing: boolean) {
  return {
    name: field(form, 'name'),
    sku: field(form, 'sku'),
    productCode: field(form, 'productCode') ?? (editing ? null : undefined),
    categoryId: choice(form, 'categoryId') ?? (editing ? null : undefined),
    unit: choice(form, 'unit'),
    sellingPrice: field(form, 'sellingPrice'),
    ...(form.has('purchasePrice') ? { purchasePrice: field(form, 'purchasePrice') ?? null } : {}),
    gstRate: choice(form, 'gstRate'),
    cessRate: field(form, 'cessRate') ?? '0',
    hsnCode: field(form, 'hsnCode') ?? (editing ? null : undefined),
    stockQuantity: field(form, 'stockQuantity') ?? (editing ? null : undefined),
    description: field(form, 'description') ?? (editing ? null : undefined),
    isActive: checkbox(form, 'isActive'),
    customAttributes: attributeValues(form, definitions),
  };
}

export async function createProduct(
  definitions: AttributeDefinition[],
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  let id: string;
  try {
    const product = await api<{ id: string }>('/products', {
      method: 'POST',
      body: productBody(form, definitions, false),
    });
    id = product.id;
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/products/${id}`);
}

export async function updateProduct(
  productId: string,
  definitions: AttributeDefinition[],
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  return run(
    () => api(`/products/${productId}`, { method: 'PATCH', body: productBody(form, definitions, true) }),
    'Product saved',
  );
}

export async function setProductActive(productId: string, isActive: boolean): Promise<ActionState> {
  return run(
    () => api(`/products/${productId}`, { method: 'PATCH', body: { isActive } }),
    isActive ? 'Product activated' : 'Product deactivated',
  );
}

export async function deleteProduct(productId: string): Promise<ActionState> {
  try {
    await api(`/products/${productId}`, { method: 'DELETE' });
  } catch (error) {
    return toActionState(error);
  }
  redirect('/products');
}

export async function saveSpecifications(
  productId: string,
  specifications: { attribute: string; value: string; unit: string }[],
): Promise<ActionState> {
  return run(
    () =>
      api(`/products/${productId}/specifications`, {
        method: 'PUT',
        body: specifications.map((spec, index) => ({
          attribute: spec.attribute.trim(),
          value: spec.value.trim(),
          unit: spec.unit.trim() || undefined,
          sortOrder: index,
        })),
      }),
    'Specifications saved',
  );
}

export async function uploadProductFile(
  productId: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: 'Choose a file to upload', fieldErrors: { file: 'Choose a file' } };
  }
  const upload = new FormData();
  upload.append('kind', String(form.get('kind') ?? 'image'));
  const title = field(form, 'title');
  if (title) upload.append('title', title);
  upload.append('file', file, file.name);
  return run(
    () => api(`/products/${productId}/files`, { method: 'POST', body: upload }),
    form.get('kind') === 'document' ? 'Document uploaded' : 'Image uploaded',
  );
}

export async function updateProductFile(
  productId: string,
  fileId: string,
  changes: { title?: string | null; sortOrder?: number },
): Promise<ActionState> {
  return run(
    () => api(`/products/${productId}/files/${fileId}`, { method: 'PATCH', body: changes }),
    changes.sortOrder === 0 ? 'Main image changed' : 'File updated',
  );
}

export async function deleteProductFile(productId: string, fileId: string): Promise<ActionState> {
  return run(() => api(`/products/${productId}/files/${fileId}`, { method: 'DELETE' }), 'File deleted');
}

// ── Categories ─────────────────────────────────────────────────────────────

export async function createCategory(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(
    () =>
      api('/product-categories', {
        method: 'POST',
        body: { name: field(form, 'name'), parentId: choice(form, 'parentId') ?? null },
      }),
    'Category added',
  );
}

export async function updateCategory(
  categoryId: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  return run(
    () =>
      api(`/product-categories/${categoryId}`, {
        method: 'PATCH',
        body: { name: field(form, 'name'), parentId: choice(form, 'parentId') ?? null },
      }),
    'Category saved',
  );
}

export async function deleteCategory(categoryId: string): Promise<ActionState> {
  return run(() => api(`/product-categories/${categoryId}`, { method: 'DELETE' }), 'Category deleted');
}

// ── Custom attributes ──────────────────────────────────────────────────────

function options(form: FormData): string[] {
  return (field(form, 'options') ?? '')
    .split(/\r?\n|,/)
    .map((option) => option.trim())
    .filter(Boolean);
}

export async function createAttribute(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(
    () =>
      api('/product-attributes', {
        method: 'POST',
        body: {
          key: field(form, 'key'),
          label: field(form, 'label'),
          type: choice(form, 'type'),
          options: options(form),
          unit: field(form, 'unit'),
          isRequired: checkbox(form, 'isRequired'),
          sortOrder: Number(field(form, 'sortOrder') ?? 0),
        },
      }),
    'Attribute added',
  );
}

export async function updateAttribute(
  attributeId: string,
  _previous: ActionState,
  form: FormData,
): Promise<ActionState> {
  return run(
    () =>
      api(`/product-attributes/${attributeId}`, {
        method: 'PATCH',
        body: {
          label: field(form, 'label'),
          ...(form.has('options') ? { options: options(form) } : {}),
          unit: field(form, 'unit') ?? null,
          isRequired: checkbox(form, 'isRequired'),
          sortOrder: Number(field(form, 'sortOrder') ?? 0),
        },
      }),
    'Attribute saved',
  );
}

export async function deleteAttribute(attributeId: string): Promise<ActionState> {
  return run(() => api(`/product-attributes/${attributeId}`, { method: 'DELETE' }), 'Attribute deleted');
}
