'use client';

import { CircleCheck, Pencil, Plus, Power, PowerOff, Search, Trash2 } from 'lucide-react';
import { useState, useTransition, type ReactNode } from 'react';
import { ActionDialog, type FormAction } from '@/components/crm/action-dialog';
import { Field, FormMessage, FormSelect } from '@/components/crm/form';
import { SearchPick, type PickOption } from '@/components/crm/search-pick';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { idle, type ActionState } from '@/lib/action-state';
import type { PriceRule, ResolvedPrice } from '@/lib/billing';
import { searchCustomers, searchProducts } from '@/lib/billing-actions';
import { CUSTOMER_TYPE_LABELS, formatMoney, formatQuantity } from '@/lib/format';
import { checkPrice, deletePriceRule, setPriceRuleActive } from '@/app/(dashboard)/product-pricing/actions';

const TYPE_OPTIONS = Object.entries(CUSTOMER_TYPE_LABELS).map(([value, label]) => ({ value, label }));

async function findProducts(q: string): Promise<PickOption[]> {
  return (await searchProducts(q)).map((product) => ({
    value: product.id,
    label: product.name,
    hint: `${product.sku} · list price ${formatMoney(product.sellingPrice)}`,
  }));
}

async function findCustomers(q: string): Promise<PickOption[]> {
  return (await searchCustomers(q)).map((customer) => ({
    value: customer.id,
    label: customer.companyName ?? customer.name,
    hint: customer.companyName ? `${customer.name} · ${customer.customerNumber}` : customer.customerNumber,
  }));
}

/** Minimum and maximum selling price of one product; the list price too for catalogue managers. */
export function LimitsDialog({
  action,
  product,
  canEditListPrice,
}: {
  action: FormAction;
  product: {
    name: string;
    sellingPrice: string;
    minSellingPrice: string | null;
    maxSellingPrice: string | null;
  };
  canEditListPrice: boolean;
}) {
  return (
    <ActionDialog
      title={`Prices of ${product.name}`}
      description="Quotations below the minimum or above the maximum need a sales manager's approval. Issued quotations and invoices keep their prices."
      action={action}
      submitLabel="Save prices"
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Edit prices of ${product.name}`}>
          <Pencil />
        </Button>
      }
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field
            label="List price"
            htmlFor="sellingPrice"
            error={state.fieldErrors?.sellingPrice}
            hint={canEditListPrice ? 'Before GST' : 'Changed on the product'}
          >
            <Input
              id="sellingPrice"
              name="sellingPrice"
              inputMode="decimal"
              required
              readOnly={!canEditListPrice}
              defaultValue={formatQuantity(product.sellingPrice)}
            />
          </Field>
          <Field label="Minimum price" htmlFor="minSellingPrice" error={state.fieldErrors?.minSellingPrice}>
            <Input
              id="minSellingPrice"
              name="minSellingPrice"
              inputMode="decimal"
              defaultValue={formatQuantity(product.minSellingPrice)}
            />
          </Field>
          <Field label="Maximum price" htmlFor="maxSellingPrice" error={state.fieldErrors?.maxSellingPrice}>
            <Input
              id="maxSellingPrice"
              name="maxSellingPrice"
              inputMode="decimal"
              defaultValue={formatQuantity(product.maxSellingPrice)}
            />
          </Field>
        </div>
      )}
    </ActionDialog>
  );
}

/** Add or edit a pricing rule. */
export function RuleDialog({
  action,
  rule,
  categories,
}: {
  action: FormAction;
  rule?: PriceRule;
  categories: { value: string; label: string }[];
}) {
  return (
    <ActionDialog
      wide
      title={rule ? `Edit ${rule.name}` : 'New pricing rule'}
      description="The lowest price that applies wins; rules never stack. Issued quotations and invoices keep their prices."
      action={action}
      submitLabel={rule ? 'Save rule' : 'Add rule'}
      trigger={
        rule ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${rule.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button>
            <Plus data-icon="inline-start" />
            New rule
          </Button>
        )
      }
    >
      {(state) => <RuleFields state={state} rule={rule} categories={categories} />}
    </ActionDialog>
  );
}

function RuleFields({
  state,
  rule,
  categories,
}: {
  state: ActionState;
  rule?: PriceRule;
  categories: { value: string; label: string }[];
}) {
  const errors = state.fieldErrors ?? {};
  const [scope, setScope] = useState(rule?.productId ? 'product' : rule?.categoryId ? 'category' : 'all');
  const [audience, setAudience] = useState(
    rule?.customerId ? 'customer' : rule?.customerType ? 'type' : 'everyone',
  );
  const [kind, setKind] = useState(rule?.price ? 'price' : 'discount');

  return (
    <div className="grid max-h-[65vh] gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
      <Field label="Rule name" htmlFor="rule-name" required error={errors.name} className="sm:col-span-2">
        <Input
          id="rule-name"
          name="name"
          required
          maxLength={120}
          defaultValue={rule?.name}
          placeholder="Dealer price, Diwali offer, 10 or more"
        />
      </Field>

      <Field label="Products" htmlFor="rule-scope">
        <FormSelect
          id="rule-scope"
          name="scope"
          value={scope}
          onValueChange={setScope}
          options={[
            { value: 'all', label: 'All products' },
            { value: 'product', label: 'One product' },
            { value: 'category', label: 'A category and its subcategories' },
          ]}
        />
      </Field>
      {scope === 'product' ? (
        <Field label="Product" htmlFor="rule-product" required error={errors.productId}>
          <SearchPick
            id="rule-product"
            name="productId"
            search={findProducts}
            invalid={Boolean(errors.productId)}
            placeholder="Search name, SKU or HSN"
            emptyText="No active products found."
            initial={
              rule?.product
                ? { value: rule.product.id, label: rule.product.name, hint: rule.product.sku }
                : null
            }
          />
        </Field>
      ) : scope === 'category' ? (
        <Field label="Category" htmlFor="rule-category" required error={errors.categoryId}>
          <FormSelect
            id="rule-category"
            name="categoryId"
            options={categories}
            defaultValue={rule?.categoryId ?? undefined}
            placeholder="Choose a category"
          />
        </Field>
      ) : (
        <div className="hidden sm:block" />
      )}

      <Field label="Customers" htmlFor="rule-audience">
        <FormSelect
          id="rule-audience"
          name="audience"
          value={audience}
          onValueChange={setAudience}
          options={[
            { value: 'everyone', label: 'Every customer' },
            { value: 'type', label: 'A customer type' },
            { value: 'customer', label: 'One customer' },
          ]}
        />
      </Field>
      {audience === 'customer' ? (
        <Field label="Customer" htmlFor="rule-customer" required error={errors.customerId}>
          <SearchPick
            id="rule-customer"
            name="customerId"
            search={findCustomers}
            invalid={Boolean(errors.customerId)}
            placeholder="Search name, number or mobile"
            emptyText="No active customers found."
            initial={
              rule?.customer
                ? { value: rule.customer.id, label: rule.customer.name, hint: rule.customer.customerNumber }
                : null
            }
          />
        </Field>
      ) : audience === 'type' ? (
        <Field label="Customer type" htmlFor="rule-type" required error={errors.customerType}>
          <FormSelect
            id="rule-type"
            name="customerType"
            options={TYPE_OPTIONS}
            defaultValue={rule?.customerType ?? 'dealer'}
          />
        </Field>
      ) : (
        <div className="hidden sm:block" />
      )}

      <Field label="Price" htmlFor="rule-kind">
        <FormSelect
          id="rule-kind"
          name="kind"
          value={kind}
          onValueChange={setKind}
          options={[
            { value: 'discount', label: 'Discount on the list price (%)' },
            { value: 'price', label: 'Fixed unit price (before GST)' },
          ]}
        />
      </Field>
      <Field
        label={kind === 'price' ? 'Unit price' : 'Discount %'}
        htmlFor="rule-amount"
        required
        error={kind === 'price' ? errors.price : errors.discountPercent}
      >
        <Input
          id="rule-amount"
          name="amount"
          inputMode="decimal"
          required
          defaultValue={formatQuantity(rule?.price ?? rule?.discountPercent ?? '')}
        />
      </Field>

      <Field label="Quantity from" htmlFor="rule-min" error={errors.minQuantity} hint="Per line">
        <Input
          id="rule-min"
          name="minQuantity"
          inputMode="decimal"
          defaultValue={formatQuantity(rule?.minQuantity ?? '1')}
        />
      </Field>
      <Field
        label="Quantity up to"
        htmlFor="rule-max"
        error={errors.maxQuantity}
        hint="Leave empty for no limit"
      >
        <Input
          id="rule-max"
          name="maxQuantity"
          inputMode="decimal"
          defaultValue={formatQuantity(rule?.maxQuantity ?? '')}
        />
      </Field>

      <Field label="Starts on" htmlFor="rule-starts" error={errors.startsOn} hint="Leave empty to start now">
        <Input
          id="rule-starts"
          name="startsOn"
          type="date"
          defaultValue={rule?.startsOn?.slice(0, 10) ?? ''}
        />
      </Field>
      <Field label="Ends on" htmlFor="rule-ends" error={errors.endsOn} hint="Inclusive; empty for no end">
        <Input id="rule-ends" name="endsOn" type="date" defaultValue={rule?.endsOn?.slice(0, 10) ?? ''} />
      </Field>

      <div className="flex items-center gap-2">
        <Checkbox id="rule-promotion" name="isPromotion" defaultChecked={rule?.isPromotion ?? false} />
        <Label htmlFor="rule-promotion" className="font-normal">
          Promotion (shown as an offer)
        </Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="rule-active" name="isActive" defaultChecked={rule?.isActive ?? true} />
        <Label htmlFor="rule-active" className="font-normal">
          Active
        </Label>
      </div>
    </div>
  );
}

/** Switch a rule on or off, or delete it (kept in the pricing history). */
export function RuleRowActions({ rule, edit }: { rule: PriceRule; edit: ReactNode }) {
  return (
    <div className="flex justify-end gap-1">
      {edit}
      <ActionDialog
        title={rule.isActive ? `Switch off ${rule.name}?` : `Switch on ${rule.name}?`}
        description={
          rule.isActive
            ? 'New quotations stop getting this price. Quotations already made keep their prices.'
            : 'New quotations get this price again while its dates and quantities apply.'
        }
        action={() => setPriceRuleActive(rule.id, !rule.isActive)}
        submitLabel={rule.isActive ? 'Switch off' : 'Switch on'}
        trigger={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={rule.isActive ? `Switch off ${rule.name}` : `Switch on ${rule.name}`}
          >
            {rule.isActive ? <PowerOff /> : <Power />}
          </Button>
        }
      />
      <ActionDialog
        title={`Delete ${rule.name}?`}
        description="The rule is removed for new quotations. It stays in the pricing history, and existing quotations and invoices keep their prices."
        action={() => deletePriceRule(rule.id)}
        submitLabel="Delete rule"
        destructive
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${rule.name}`}>
            <Trash2 />
          </Button>
        }
      />
    </div>
  );
}

/** Look up the price a quotation would get, and why. */
export function PriceCheck() {
  const [product, setProduct] = useState<PickOption | null>(null);
  const [customer, setCustomer] = useState<PickOption | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [date, setDate] = useState('');
  const [result, setResult] = useState<ResolvedPrice | null>(null);
  const [state, setState] = useState<ActionState>(idle);
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      if (!product) {
        setState({ ok: false, message: 'Choose a product first.' });
        return;
      }
      const answer = await checkPrice({
        productId: product.value,
        customerId: customer?.value,
        quantity,
        date,
      });
      if ('price' in answer) {
        setResult(answer.price);
        setState(idle);
      } else {
        setResult(null);
        setState(answer);
      }
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Price check</CardTitle>
          <CardDescription>
            The price a new quotation gets for this product, customer, quantity and date. Nothing is saved.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Product" htmlFor="check-product" required>
            <SearchPick
              id="check-product"
              name="productId"
              search={findProducts}
              placeholder="Search name, SKU or HSN"
              emptyText="No active products found."
              onChange={setProduct}
            />
          </Field>
          <Field label="Customer" htmlFor="check-customer" hint="Optional: customer and type prices">
            <SearchPick
              id="check-customer"
              name="customerId"
              search={findCustomers}
              placeholder="Search name, number or mobile"
              emptyText="No active customers found."
              onChange={setCustomer}
            />
          </Field>
          <Field label="Quantity" htmlFor="check-quantity">
            <Input
              id="check-quantity"
              inputMode="decimal"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </Field>
          <Field label="Date" htmlFor="check-date" hint="Defaults to today">
            <Input
              id="check-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-3 sm:col-span-2">
            <FormMessage state={state} />
            <Button type="button" className="w-fit" onClick={run} disabled={pending}>
              <Search data-icon="inline-start" />
              {pending ? 'Checking...' : 'Check price'}
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card aria-live="polite">
        <CardHeader>
          <CardTitle className="font-bold">Result</CardTitle>
          <CardDescription>
            {result ? product?.label : 'Choose a product and check the price.'}
          </CardDescription>
        </CardHeader>
        {result ? (
          <CardContent className="flex flex-col gap-3">
            <div className="title-display text-3xl tabular-nums">{formatMoney(result.unitPrice)}</div>
            <p className="flex items-center gap-2 text-sm">
              <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
              {result.reason}
              {result.rule?.isPromotion ? <Badge variant="outline">Promotion</Badge> : null}
            </p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">List price</dt>
              <dd className="text-right tabular-nums">{formatMoney(result.listPrice)}</dd>
              <dt className="text-muted-foreground">Below list price</dt>
              <dd className="text-right tabular-nums">{formatQuantity(result.discountPercent)}%</dd>
              <dt className="text-muted-foreground">Minimum price</dt>
              <dd className="text-right tabular-nums">
                {result.minSellingPrice ? formatMoney(result.minSellingPrice) : 'None'}
              </dd>
              <dt className="text-muted-foreground">Maximum price</dt>
              <dd className="text-right tabular-nums">
                {result.maxSellingPrice ? formatMoney(result.maxSellingPrice) : 'None'}
              </dd>
              <dt className="text-muted-foreground">GST rate</dt>
              <dd className="text-right tabular-nums">{formatQuantity(result.gstRate)}%</dd>
            </dl>
            <p className="text-xs text-muted-foreground">Prices are per unit and exclude GST.</p>
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
