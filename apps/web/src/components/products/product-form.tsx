'use client';

import { Field, FormMessage, FormSelect, SubmitButton, useActionForm } from '@/components/crm/form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { ActionState } from '@/lib/action-state';
import type { AttributeDefinition, GstReference, Product } from '@/lib/billing';
import { formatQuantity } from '@/lib/format';

interface CategoryChoice {
  id: string;
  path: string;
}

interface Props {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
  product?: Product;
  categories: CategoryChoice[];
  attributes: AttributeDefinition[];
  reference: GstReference;
  /** Purchase price is shown only to people allowed to see costs. */
  showCost: boolean;
  submitLabel: string;
}

/** Create or edit a product: identity, pricing and GST, stock and the organisation's custom attributes. */
export function ProductForm({
  action,
  product,
  categories,
  attributes,
  reference,
  showCost,
  submitLabel,
}: Props) {
  const [state, onSubmit, pending] = useActionForm(action);
  const errors = state.fieldErrors ?? {};
  const attributeValue = (key: string) => product?.customAttributes?.[key];

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Product</CardTitle>
          <CardDescription>How the product is named and found.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="name" required error={errors.name} className="sm:col-span-2">
            <Input
              id="name"
              name="name"
              required
              maxLength={200}
              defaultValue={product?.name}
              aria-invalid={!!errors.name}
            />
          </Field>
          <Field
            label="SKU"
            htmlFor="sku"
            required
            error={errors.sku}
            hint="Your stock-keeping code, unique per product"
          >
            <Input
              id="sku"
              name="sku"
              required
              maxLength={60}
              defaultValue={product?.sku}
              aria-invalid={!!errors.sku}
            />
          </Field>
          <Field
            label="Product code"
            htmlFor="productCode"
            error={errors.productCode}
            hint="Model or manufacturer code (optional)"
          >
            <Input
              id="productCode"
              name="productCode"
              maxLength={60}
              defaultValue={product?.productCode ?? ''}
            />
          </Field>
          <Field label="Category" htmlFor="categoryId" error={errors.categoryId} className="sm:col-span-2">
            <FormSelect
              id="categoryId"
              name="categoryId"
              defaultValue={product?.categoryId ?? 'none'}
              options={[
                { value: 'none', label: 'No category' },
                ...categories.map((category) => ({ value: category.id, label: category.path })),
              ]}
            />
          </Field>
          <Field
            label="Description"
            htmlFor="description"
            error={errors.description}
            className="sm:col-span-2"
          >
            <Textarea
              id="description"
              name="description"
              rows={4}
              maxLength={5000}
              defaultValue={product?.description ?? ''}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Price and GST</CardTitle>
          <CardDescription>
            Prices exclude GST. Quotations and invoices use these as defaults.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field
            label="Selling price"
            htmlFor="sellingPrice"
            required
            error={errors.sellingPrice}
            hint="Per unit, before GST"
          >
            <Input
              id="sellingPrice"
              name="sellingPrice"
              inputMode="decimal"
              required
              defaultValue={product?.sellingPrice}
              aria-invalid={!!errors.sellingPrice}
            />
          </Field>
          {showCost ? (
            <Field
              label="Purchase price"
              htmlFor="purchasePrice"
              error={errors.purchasePrice}
              hint="Visible only to people who can see costs"
            >
              <Input
                id="purchasePrice"
                name="purchasePrice"
                inputMode="decimal"
                defaultValue={product?.purchasePrice ?? ''}
              />
            </Field>
          ) : null}
          <Field label="Unit" htmlFor="unit" required error={errors.unit} hint="GST unit code (UQC)">
            <FormSelect
              id="unit"
              name="unit"
              defaultValue={product?.unit ?? 'NOS'}
              options={reference.units.map((unit) => ({
                value: unit.code,
                label: `${unit.code}, ${unit.name}`,
              }))}
            />
          </Field>
          <Field label="GST rate" htmlFor="gstRate" required error={errors.gstRate}>
            <FormSelect
              id="gstRate"
              name="gstRate"
              defaultValue={product ? formatQuantity(product.gstRate) : '18'}
              options={reference.gstRates.map((rate) => ({ value: rate, label: `${rate}%` }))}
            />
          </Field>
          <Field
            label="Cess rate (%)"
            htmlFor="cessRate"
            error={errors.cessRate}
            hint="Compensation cess, usually 0"
          >
            <Input
              id="cessRate"
              name="cessRate"
              inputMode="decimal"
              defaultValue={product ? formatQuantity(product.cessRate) : '0'}
            />
          </Field>
          <Field
            label="HSN/SAC code"
            htmlFor="hsnCode"
            error={errors.hsnCode}
            hint="4, 6 or 8 digits; required on tax invoices"
          >
            <Input
              id="hsnCode"
              name="hsnCode"
              inputMode="numeric"
              maxLength={8}
              defaultValue={product?.hsnCode ?? ''}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stock and availability</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Stock quantity"
            htmlFor="stockQuantity"
            error={errors.stockQuantity}
            hint="Optional, for reference"
          >
            <Input
              id="stockQuantity"
              name="stockQuantity"
              inputMode="decimal"
              defaultValue={product?.stockQuantity ? formatQuantity(product.stockQuantity) : ''}
            />
          </Field>
          <div className="flex items-center gap-3 self-end pb-2">
            <Checkbox id="isActive" name="isActive" defaultChecked={product?.isActive ?? true} />
            <Label htmlFor="isActive" className="font-normal">
              Active (can be added to new quotations and invoices)
            </Label>
          </div>
        </CardContent>
      </Card>

      {attributes.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Attributes</CardTitle>
            <CardDescription>Fields your organisation defined for every product.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {attributes.map((attribute) => {
              const name = `attr.${attribute.key}`;
              const id = `attr-${attribute.key}`;
              const error = errors[`customAttributes.${attribute.key}`];
              const label = attribute.unit ? `${attribute.label} (${attribute.unit})` : attribute.label;
              const value = attributeValue(attribute.key);
              if (attribute.type === 'boolean') {
                return (
                  <div key={attribute.key} className="flex items-center gap-3 self-end pb-2">
                    <Checkbox id={id} name={name} defaultChecked={value === true} />
                    <Label htmlFor={id} className="font-normal">
                      {label}
                    </Label>
                  </div>
                );
              }
              return (
                <Field
                  key={attribute.key}
                  label={label}
                  htmlFor={id}
                  required={attribute.isRequired}
                  error={error}
                >
                  {attribute.type === 'select' ? (
                    <FormSelect
                      id={id}
                      name={name}
                      defaultValue={typeof value === 'string' ? value : 'none'}
                      invalid={!!error}
                      options={[
                        { value: 'none', label: 'Not set' },
                        ...attribute.options.map((option) => ({ value: option, label: option })),
                      ]}
                    />
                  ) : (
                    <Input
                      id={id}
                      name={name}
                      inputMode={attribute.type === 'number' ? 'decimal' : undefined}
                      defaultValue={value === undefined ? '' : String(value)}
                      aria-invalid={!!error}
                    />
                  )}
                </Field>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3">
        <FormMessage state={state} />
        <div>
          <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
        </div>
      </div>
    </form>
  );
}
