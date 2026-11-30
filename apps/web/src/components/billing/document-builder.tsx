'use client';

import {
  Building2,
  LoaderCircle,
  PackagePlus,
  Plus,
  Search,
  Tag,
  Trash2,
  TriangleAlert,
  Truck,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import { Field, FormMessage, FormSelect } from '@/components/crm/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { idle, type ActionState } from '@/lib/action-state';
import type {
  CustomerOption,
  DocumentKind,
  GstReference,
  LinePricing,
  PreviewResult,
  ProductListItem,
} from '@/lib/billing';
import {
  createQuickCustomer,
  previewDocument,
  saveDocument,
  searchCustomers,
  searchProducts,
  type DocumentInput,
  type LineInput,
  type QuickCustomer,
} from '@/lib/billing-actions';
import { formatMoney, formatQuantity } from '@/lib/format';
import { isZero } from '@/lib/money';

export interface BuilderInitial {
  id: string | null;
  customer: CustomerOption | null;
  placeOfSupplyState: string | null;
  items: LineInput[];
  overallDiscountType: 'percent' | 'amount';
  overallDiscountValue: string;
  terms: string;
  notes: string;
  paymentTerms?: string;
  quotationDate?: string;
  validUntil?: string;
  leadId?: string | null;
}

interface Line extends LineInput {
  key: number;
  /** The price came from the catalogue or a pricing rule and follows them until someone types one. */
  autoPrice?: boolean;
}

/** "9500.00" -> "9500"; keeps paise when there are any. */
const plainPrice = (value: string) => value.replace(/\.00$/, '');

/** Takes the rule price for lines whose price nobody has typed. */
function applySuggestedPrices(lines: Line[], preview: PreviewResult): Line[] {
  const suggested = new Map((preview.pricing ?? []).map((p) => [p.lineNo, p.suggested.unitPrice]));
  let changed = false;
  const next = lines.map((line, index) => {
    const price = suggested.get(index + 1);
    if (!line.autoPrice || price === undefined || Number(price) === Number(line.unitPrice)) return line;
    changed = true;
    return { ...line, unitPrice: plainPrice(price) };
  });
  return changed ? next : lines;
}

const KIND_LABEL: Record<DocumentKind, string> = {
  quotation: 'quotation',
  proforma: 'proforma invoice',
  invoice: 'tax invoice',
};

function lineFromProduct(product: ProductListItem): LineInput {
  return {
    productId: product.id,
    itemType: 'product',
    description: product.name,
    hsnCode: product.hsnCode ?? '',
    unit: product.unit,
    quantity: '1',
    unitPrice: product.sellingPrice,
    discountType: 'percent',
    discountValue: '0',
    gstRate: formatQuantity(product.gstRate),
    cessRate: formatQuantity(product.cessRate),
  };
}

function blankLine(itemType: LineInput['itemType']): LineInput {
  return {
    productId: null,
    itemType,
    description: '',
    hsnCode: '',
    unit: 'NOS',
    quantity: '1',
    unitPrice: '',
    discountType: 'percent',
    discountValue: '0',
    gstRate: '18',
    cessRate: '0',
  };
}

/**
 * Builds a quotation, proforma invoice or tax invoice. Every amount shown comes from the server's
 * GST engine (decimal arithmetic in paise): the browser never calculates tax or totals itself.
 */
export function DocumentBuilder({
  kind,
  initial,
  reference,
}: {
  kind: DocumentKind;
  initial: BuilderInitial;
  reference: GstReference;
}) {
  const [customer, setCustomer] = useState<CustomerOption | null>(initial.customer);
  const [placeOfSupply, setPlaceOfSupply] = useState<string>(initial.placeOfSupplyState ?? 'auto');
  const [lines, setLines] = useState<Line[]>(initial.items.map((item, index) => ({ ...item, key: index })));
  const [nextKey, setNextKey] = useState(initial.items.length);
  const [discountType, setDiscountType] = useState(initial.overallDiscountType);
  const [discountValue, setDiscountValue] = useState(initial.overallDiscountValue);
  const [terms, setTerms] = useState(initial.terms);
  const [notes, setNotes] = useState(initial.notes);
  const [paymentTerms, setPaymentTerms] = useState(initial.paymentTerms ?? '');
  const [quotationDate, setQuotationDate] = useState(initial.quotationDate ?? '');
  const [validUntil, setValidUntil] = useState(initial.validUntil ?? '');
  // The last server calculation and the inputs it was made for.
  const [calculated, setCalculated] = useState<{
    key: string;
    preview: PreviewResult | null;
    state: ActionState;
  }>({
    key: '',
    preview: null,
    state: idle,
  });
  const [saveState, setSaveState] = useState<ActionState>(idle);
  const [saving, startSaving] = useTransition();
  const [customerOpen, setCustomerOpen] = useState(false);
  const [productOpen, setProductOpen] = useState(false);

  const input = (): DocumentInput => ({
    customerId: customer?.id ?? '',
    placeOfSupplyState: placeOfSupply === 'auto' ? null : placeOfSupply,
    items: lines.map(withoutKey),
    overallDiscountType: discountType,
    overallDiscountValue: discountValue,
    terms,
    notes,
    paymentTerms,
    quotationDate,
    validUntil,
    leadId: initial.leadId ?? null,
  });

  // Recalculate on the server shortly after the last change; answers for older inputs are ignored.
  const ready = Boolean(customer) && lines.length > 0;
  const calculationKey = JSON.stringify([customer?.id, placeOfSupply, lines, discountType, discountValue]);
  useEffect(() => {
    if (!ready) return;
    const key = calculationKey;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await previewDocument(kind, input());
      if (cancelled) return;
      setCalculated(
        'preview' in result
          ? { key, preview: result.preview, state: idle }
          : { key, preview: null, state: result },
      );
      // Customer, quantity or date changed: lines that follow the price list take the new price.
      if ('preview' in result) setLines((current) => applySuggestedPrices(current, result.preview));
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- calculationKey captures every input of the calculation
  }, [calculationKey, kind, ready]);
  const calculating = ready && calculated.key !== calculationKey;
  const preview = ready ? calculated.preview : null;
  const previewState = ready && !calculating ? calculated.state : idle;

  const errors = { ...(previewState.fieldErrors ?? {}), ...(saveState.fieldErrors ?? {}) };
  const update = (key: number, change: Partial<Omit<Line, 'key'>>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));
  const addLine = (line: Omit<Line, 'key'>) => {
    setLines((current) => [...current, { ...line, key: nextKey }]);
    setNextKey((value) => value + 1);
  };

  const save = () =>
    startSaving(async () => {
      if (!customer) {
        setSaveState({ ok: false, message: 'Choose a customer first.' });
        return;
      }
      setSaveState(await saveDocument(kind, initial.id, input()));
    });

  const totals = preview?.totals;
  const intra = preview ? preview.supplyType === 'intra' : true;

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Customer</CardTitle>
            <CardDescription>
              GST is charged by the place of supply: same state as you means CGST and SGST, otherwise IGST.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:col-span-2">
              {customer ? (
                <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
                  <div className="flex items-start gap-3">
                    <Building2 className="mt-0.5 size-5 text-muted-foreground" aria-hidden />
                    <div>
                      <div className="font-medium">{customer.companyName ?? customer.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {customer.companyName ? `${customer.name} · ` : ''}
                        {customer.customerNumber}
                        {customer.gstin ? ` · GSTIN ${customer.gstin}` : ' · Unregistered'}
                      </div>
                    </div>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setCustomerOpen(true)}>
                    Change
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="w-fit"
                  onClick={() => setCustomerOpen(true)}
                >
                  <Search data-icon="inline-start" />
                  Choose customer
                </Button>
              )}
              {errors.customerId ? <p className="text-sm text-destructive">{errors.customerId}</p> : null}
            </div>
            <Field label="Place of supply" htmlFor="placeOfSupply" error={errors.placeOfSupplyState}>
              <FormSelect
                id="placeOfSupply"
                name="placeOfSupply"
                value={placeOfSupply}
                onValueChange={setPlaceOfSupply}
                options={[
                  { value: 'auto', label: "From the customer's address" },
                  ...reference.states.map((state) => ({
                    value: state.code,
                    label: `${state.code} ${state.name}`,
                  })),
                ]}
              />
            </Field>
            {kind === 'quotation' ? (
              <Field
                label="Quotation date"
                htmlFor="quotationDate"
                error={errors.quotationDate}
                hint="Defaults to today"
              >
                <Input
                  id="quotationDate"
                  type="date"
                  value={quotationDate}
                  onChange={(e) => setQuotationDate(e.target.value)}
                />
              </Field>
            ) : null}
            {kind !== 'invoice' ? (
              <Field
                label="Valid until"
                htmlFor="validUntil"
                error={errors.validUntil}
                hint="Defaults to your company setting"
              >
                <Input
                  id="validUntil"
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                />
              </Field>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Items</CardTitle>
            <CardDescription>
              Prices exclude GST. Charges such as delivery are taxed at their own rate and take no discount.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {lines.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                Add products from your catalogue, or a custom line.
              </p>
            ) : null}
            {lines.map((line, index) => {
              const path = `items.${index}`;
              const calc = preview?.items[index];
              const pricing = preview?.pricing?.find((p) => p.lineNo === index + 1);
              return (
                <div key={line.key} className="flex flex-col gap-3 rounded-lg border p-3">
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="mt-2 w-5 text-sm text-muted-foreground tabular-nums">{index + 1}</span>
                    <Field
                      label="Description"
                      htmlFor={`${path}.description`}
                      error={errors[`${path}.description`]}
                      className="min-w-48 flex-1"
                    >
                      <Input
                        id={`${path}.description`}
                        value={line.description}
                        maxLength={500}
                        onChange={(e) => update(line.key, { description: e.target.value })}
                      />
                    </Field>
                    <Field label="Type" htmlFor={`${path}.itemType`} className="w-32">
                      <FormSelect
                        id={`${path}.itemType`}
                        name={`${path}.itemType`}
                        value={line.itemType}
                        onValueChange={(value) =>
                          update(line.key, {
                            itemType: value as LineInput['itemType'],
                            ...(value === 'charge' ? { discountValue: '0' } : {}),
                          })
                        }
                        options={[
                          { value: 'product', label: 'Item' },
                          { value: 'charge', label: 'Charge' },
                          { value: 'optional', label: 'Optional' },
                        ]}
                      />
                    </Field>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="mt-6"
                      aria-label={`Remove line ${index + 1}`}
                      onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <Field label="HSN/SAC" htmlFor={`${path}.hsnCode`} error={errors[`${path}.hsnCode`]}>
                      <Input
                        id={`${path}.hsnCode`}
                        inputMode="numeric"
                        maxLength={8}
                        value={line.hsnCode}
                        onChange={(e) => update(line.key, { hsnCode: e.target.value })}
                      />
                    </Field>
                    <Field label="Quantity" htmlFor={`${path}.quantity`} error={errors[`${path}.quantity`]}>
                      <Input
                        id={`${path}.quantity`}
                        inputMode="decimal"
                        value={line.quantity}
                        onChange={(e) => update(line.key, { quantity: e.target.value })}
                      />
                    </Field>
                    <Field label="Unit" htmlFor={`${path}.unit`} error={errors[`${path}.unit`]}>
                      <Input
                        id={`${path}.unit`}
                        maxLength={20}
                        value={line.unit}
                        onChange={(e) => update(line.key, { unit: e.target.value.toUpperCase() })}
                      />
                    </Field>
                    <Field label="Price" htmlFor={`${path}.unitPrice`} error={errors[`${path}.unitPrice`]}>
                      <Input
                        id={`${path}.unitPrice`}
                        inputMode="decimal"
                        value={line.unitPrice}
                        onChange={(e) => update(line.key, { unitPrice: e.target.value, autoPrice: false })}
                      />
                    </Field>
                    <Field
                      label="Discount"
                      htmlFor={`${path}.discountValue`}
                      error={errors[`${path}.discountValue`]}
                    >
                      <div className="flex gap-1">
                        <Input
                          id={`${path}.discountValue`}
                          inputMode="decimal"
                          value={line.discountValue}
                          disabled={line.itemType === 'charge'}
                          onChange={(e) => update(line.key, { discountValue: e.target.value })}
                        />
                        <FormSelect
                          id={`${path}.discountType`}
                          name={`${path}.discountType`}
                          className="w-16"
                          value={line.discountType}
                          disabled={line.itemType === 'charge'}
                          onValueChange={(value) =>
                            update(line.key, { discountType: value as LineInput['discountType'] })
                          }
                          options={[
                            { value: 'percent', label: '%' },
                            { value: 'amount', label: 'Rs' },
                          ]}
                        />
                      </div>
                    </Field>
                    <Field label="GST" htmlFor={`${path}.gstRate`} error={errors[`${path}.gstRate`]}>
                      <FormSelect
                        id={`${path}.gstRate`}
                        name={`${path}.gstRate`}
                        value={line.gstRate}
                        onValueChange={(value) => update(line.key, { gstRate: value })}
                        options={reference.gstRates.map((rate) => ({ value: rate, label: `${rate}%` }))}
                      />
                    </Field>
                  </div>
                  {pricing ? <PricingNote pricing={pricing} /> : null}
                  <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t pt-2 text-sm tabular-nums">
                    {line.itemType === 'optional' ? (
                      <Badge variant="secondary">Not included in the total</Badge>
                    ) : null}
                    <span className="text-muted-foreground">
                      Taxable{' '}
                      <span className="text-foreground">{calc ? formatMoney(calc.taxableValue) : '...'}</span>
                    </span>
                    <span className="text-muted-foreground">
                      GST{' '}
                      <span className="text-foreground">
                        {calc ? formatMoney(addStrings(calc.cgst, calc.sgst, calc.igst, calc.cess)) : '...'}
                      </span>
                    </span>
                    <span className="font-medium">{calc ? formatMoney(calc.lineTotal) : '...'}</span>
                  </div>
                </div>
              );
            })}
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => setProductOpen(true)}>
                <PackagePlus data-icon="inline-start" />
                Add product
              </Button>
              <Button type="button" variant="outline" onClick={() => addLine(blankLine('product'))}>
                <Plus data-icon="inline-start" />
                Custom line
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  addLine({
                    ...blankLine('charge'),
                    description: 'Delivery and installation',
                  })
                }
              >
                <Truck data-icon="inline-start" />
                Add charge
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Terms and notes</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {kind === 'quotation' ? (
              <Field label="Payment terms" htmlFor="paymentTerms" error={errors.paymentTerms}>
                <Textarea
                  id="paymentTerms"
                  rows={2}
                  maxLength={2000}
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                />
              </Field>
            ) : null}
            <Field
              label="Terms and conditions"
              htmlFor="terms"
              error={errors.terms}
              hint="Printed on the PDF; leave empty for your default terms"
            >
              <Textarea
                id="terms"
                rows={5}
                maxLength={5000}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
              />
            </Field>
            <Field label="Notes" htmlFor="notes" error={errors.notes} hint="Printed on the PDF">
              <Textarea
                id="notes"
                rows={2}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-4 xl:sticky xl:top-20 xl:self-start">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              Totals
              {calculating ? (
                <LoaderCircle
                  className="size-4 animate-spin text-muted-foreground"
                  aria-label="Calculating"
                />
              ) : null}
            </CardTitle>
            <CardDescription>
              {preview
                ? `${preview.supplyType === 'intra' ? 'Within the state: CGST and SGST' : 'Inter-state: IGST'} (place of supply ${preview.placeOfSupplyState})`
                : 'Choose a customer and add items to calculate GST.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 tabular-nums">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="text-right">{totals ? formatMoney(totals.subtotal) : ''}</span>
              <span className="self-center text-muted-foreground">Overall discount</span>
              <div className="flex justify-end gap-1">
                <Input
                  aria-label="Overall discount"
                  className="h-8 w-24 text-right"
                  inputMode="decimal"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                />
                <FormSelect
                  id="overallDiscountType"
                  name="overallDiscountType"
                  className="h-8 w-16"
                  value={discountType}
                  onValueChange={(value) => setDiscountType(value as 'percent' | 'amount')}
                  options={[
                    { value: 'amount', label: 'Rs' },
                    { value: 'percent', label: '%' },
                  ]}
                />
              </div>
              {errors.overallDiscountValue ? (
                <p className="col-span-2 text-right text-destructive">{errors.overallDiscountValue}</p>
              ) : null}
              {totals && !isZero(totals.discountTotal) ? (
                <>
                  <span className="text-muted-foreground">Discount</span>
                  <span className="text-right">-{formatMoney(totals.discountTotal)}</span>
                </>
              ) : null}
              {totals && !isZero(totals.chargesTotal) ? (
                <>
                  <span className="text-muted-foreground">Charges</span>
                  <span className="text-right">{formatMoney(totals.chargesTotal)}</span>
                </>
              ) : null}
              <span className="text-muted-foreground">Taxable value</span>
              <span className="text-right">{totals ? formatMoney(totals.taxableTotal) : ''}</span>
              {intra ? (
                <>
                  <span className="text-muted-foreground">CGST</span>
                  <span className="text-right">{totals ? formatMoney(totals.cgstTotal) : ''}</span>
                  <span className="text-muted-foreground">SGST</span>
                  <span className="text-right">{totals ? formatMoney(totals.sgstTotal) : ''}</span>
                </>
              ) : (
                <>
                  <span className="text-muted-foreground">IGST</span>
                  <span className="text-right">{totals ? formatMoney(totals.igstTotal) : ''}</span>
                </>
              )}
              {totals && !isZero(totals.cessTotal) ? (
                <>
                  <span className="text-muted-foreground">Cess</span>
                  <span className="text-right">{formatMoney(totals.cessTotal)}</span>
                </>
              ) : null}
              {totals && !isZero(totals.roundOff) ? (
                <>
                  <span className="text-muted-foreground">Round off</span>
                  <span className="text-right">{formatMoney(totals.roundOff)}</span>
                </>
              ) : null}
              <span className="border-t pt-2 text-base font-semibold">Total</span>
              <span className="border-t pt-2 text-right text-base font-semibold">
                {totals ? formatMoney(totals.grandTotal) : ''}
              </span>
            </div>
            {previewState.ok === false ? <FormMessage state={previewState} /> : null}
          </CardContent>
        </Card>
        <FormMessage state={saveState} />
        <Button type="button" size="lg" disabled={saving} onClick={save}>
          {saving ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
          {initial.id ? 'Save changes' : `Save ${KIND_LABEL[kind]}`}
        </Button>
        {kind === 'invoice' ? (
          <p className="text-xs text-muted-foreground">
            Saved as a draft. The invoice number is assigned when you issue it; after that it cannot be
            edited.
          </p>
        ) : null}
      </div>

      <CustomerPicker
        open={customerOpen}
        onOpenChange={setCustomerOpen}
        onPick={setCustomer}
        reference={reference}
      />
      <ProductPicker
        open={productOpen}
        onOpenChange={setProductOpen}
        onPick={(product) => addLine({ ...lineFromProduct(product), autoPrice: true })}
      />
    </div>
  );
}

/** Where a catalogue line's price comes from, the allowed range, and whether it needs approval. */
function PricingNote({ pricing }: { pricing: LinePricing }) {
  const { suggested } = pricing;
  const limits = [
    suggested.minSellingPrice ? `from ${formatMoney(suggested.minSellingPrice)}` : null,
    suggested.maxSellingPrice ? `up to ${formatMoney(suggested.maxSellingPrice)}` : null,
  ].filter(Boolean);
  const outside =
    pricing.status === 'below_minimum'
      ? `Net price ${formatMoney(pricing.netUnitPrice)} is below the minimum of ${formatMoney(suggested.minSellingPrice ?? '0')}`
      : pricing.status === 'above_maximum'
        ? `Net price ${formatMoney(pricing.netUnitPrice)} is above the maximum of ${formatMoney(suggested.maxSellingPrice ?? '0')}`
        : null;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
        <Tag className="size-4 shrink-0" aria-hidden />
        {suggested.rule ? (
          <span>
            {suggested.reason}: {formatMoney(suggested.unitPrice)} (list price{' '}
            {formatMoney(suggested.listPrice)})
          </span>
        ) : (
          <span>List price {formatMoney(suggested.listPrice)}</span>
        )}
        {limits.length ? <span>Allowed {limits.join(' ')}</span> : null}
      </p>
      {outside ? (
        <p
          role={pricing.needsApproval ? 'alert' : undefined}
          className={
            pricing.needsApproval ? 'flex items-center gap-2 text-destructive' : 'flex items-center gap-2'
          }
        >
          <TriangleAlert
            className={pricing.needsApproval ? 'size-4 shrink-0' : 'size-4 shrink-0 text-warning'}
            aria-hidden
          />
          {pricing.needsApproval
            ? `${outside}. A sales manager has to approve this price.`
            : `${outside}. Saving records your approval.`}
        </p>
      ) : null}
    </div>
  );
}

function withoutKey(line: Line): LineInput {
  const { key, autoPrice, ...rest } = line;
  void key;
  void autoPrice;
  return rest;
}

/** Adds 2-decimal amount strings exactly (integer paise), for display of tax per line. */
function addStrings(...values: string[]): string {
  let paise = 0n;
  for (const value of values) {
    const negative = value.startsWith('-');
    const [whole, fraction = ''] = value.replace('-', '').split('.');
    const amount = BigInt(whole + fraction.padEnd(2, '0').slice(0, 2));
    paise += negative ? -amount : amount;
  }
  const sign = paise < 0n ? '-' : '';
  const abs = paise < 0n ? -paise : paise;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function useSearch<T>(open: boolean, search: (q: string) => Promise<T[]>) {
  const [query, setQuery] = useState('');
  // Results and the query they answer; loading while they do not match the current query.
  const [found, setFound] = useState<{ query: string | null; results: T[] }>({ query: null, results: [] });
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const results = await search(query);
        if (!cancelled) setFound({ query, results });
      } catch {
        if (!cancelled) setFound({ query, results: [] });
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, search]);
  return { query, setQuery, results: found.results, loading: open && found.query !== query };
}

function CustomerPicker({
  open,
  onOpenChange,
  onPick,
  reference,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (customer: CustomerOption) => void;
  reference: GstReference;
}) {
  const { query, setQuery, results, loading } = useSearch(open, searchCustomers);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<QuickCustomer>({
    name: '',
    companyName: '',
    mobile: '',
    email: '',
    gstin: '',
    stateCode: 'none',
    line1: '',
    city: '',
    pincode: '',
  });
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  const errors = state.fieldErrors ?? {};
  const pick = (customer: CustomerOption) => {
    onPick(customer);
    onOpenChange(false);
    setCreating(false);
  };
  const set = (change: Partial<QuickCustomer>) => setDraft((current) => ({ ...current, ...change }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{creating ? 'New customer' : 'Choose customer'}</DialogTitle>
          <DialogDescription>
            {creating
              ? 'GSTIN and state decide how GST is charged.'
              : 'Search by name, company, phone, e-mail or GSTIN.'}
          </DialogDescription>
        </DialogHeader>
        {creating ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact name" htmlFor="qc-name" required error={errors.name}>
              <Input id="qc-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Company" htmlFor="qc-company" error={errors.companyName}>
              <Input
                id="qc-company"
                value={draft.companyName}
                onChange={(e) => set({ companyName: e.target.value })}
              />
            </Field>
            <Field label="Mobile" htmlFor="qc-mobile" error={errors.mobile}>
              <Input
                id="qc-mobile"
                inputMode="tel"
                value={draft.mobile}
                onChange={(e) => set({ mobile: e.target.value })}
              />
            </Field>
            <Field label="E-mail" htmlFor="qc-email" error={errors.email}>
              <Input
                id="qc-email"
                type="email"
                value={draft.email}
                onChange={(e) => set({ email: e.target.value })}
              />
            </Field>
            <Field
              label="GSTIN"
              htmlFor="qc-gstin"
              error={errors.gstin}
              hint="Leave empty for unregistered buyers"
            >
              <Input
                id="qc-gstin"
                maxLength={15}
                value={draft.gstin}
                onChange={(e) => {
                  const gstin = e.target.value.toUpperCase();
                  // A GSTIN starts with its state code, so the state follows it.
                  const state = reference.states.find((s) => s.code === gstin.slice(0, 2));
                  set({ gstin, ...(state ? { stateCode: state.code } : {}) });
                }}
              />
            </Field>
            <Field label="State" htmlFor="qc-state" required error={errors.stateCode}>
              <FormSelect
                id="qc-state"
                name="stateCode"
                value={draft.stateCode}
                onValueChange={(value) => set({ stateCode: value })}
                options={[
                  { value: 'none', label: 'Choose state' },
                  ...reference.states.map((s) => ({ value: s.code, label: `${s.code} ${s.name}` })),
                ]}
              />
            </Field>
            <Field
              label="Billing address"
              htmlFor="qc-line1"
              error={errors['addresses.0.line1']}
              className="sm:col-span-2"
            >
              <Input id="qc-line1" value={draft.line1} onChange={(e) => set({ line1: e.target.value })} />
            </Field>
            <Field label="City" htmlFor="qc-city" error={errors['addresses.0.city']}>
              <Input id="qc-city" value={draft.city} onChange={(e) => set({ city: e.target.value })} />
            </Field>
            <Field label="PIN code" htmlFor="qc-pin" error={errors['addresses.0.pincode']}>
              <Input
                id="qc-pin"
                inputMode="numeric"
                maxLength={6}
                value={draft.pincode}
                onChange={(e) => set({ pincode: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-2">
              <FormMessage state={state} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search customers"
                className="pl-8"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search customers"
              />
            </div>
            <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
              {results.length === 0 ? (
                <li className="p-4 text-sm text-muted-foreground">
                  {loading ? 'Searching...' : 'No customers found.'}
                </li>
              ) : (
                results.map((customer) => (
                  <li key={customer.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                      onClick={() => pick(customer)}
                    >
                      <span className="font-medium">{customer.companyName ?? customer.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {customer.companyName ? `${customer.name} · ` : ''}
                        {customer.customerNumber}
                        {customer.gstin ? ` · ${customer.gstin}` : ''}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        )}
        <DialogFooter>
          {creating ? (
            <>
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>
                Back to search
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await createQuickCustomer({
                      ...draft,
                      stateCode: draft.stateCode === 'none' ? '' : draft.stateCode,
                    });
                    if ('customer' in result) {
                      setState(idle);
                      pick(result.customer);
                    } else {
                      setState(result);
                    }
                  })
                }
              >
                {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
                Create and use
              </Button>
            </>
          ) : (
            <Button type="button" variant="outline" onClick={() => setCreating(true)}>
              <UserPlus data-icon="inline-start" />
              New customer
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ProductPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (product: ProductListItem) => void;
}) {
  const { query, setQuery, results, loading } = useSearch(open, searchProducts);
  const [added, setAdded] = useState<string[]>([]);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setAdded([]);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add products</DialogTitle>
          <DialogDescription>
            Price, unit, HSN code and GST rate come from the catalogue; you can change them on the line.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Label htmlFor="product-search" className="sr-only">
            Search products
          </Label>
          <Input
            id="product-search"
            className="pl-8"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, SKU or HSN"
          />
        </div>
        <ul className="max-h-96 divide-y overflow-y-auto rounded-lg border">
          {results.length === 0 ? (
            <li className="p-4 text-sm text-muted-foreground">
              {loading ? 'Searching...' : 'No active products found.'}
            </li>
          ) : (
            results.map((product) => (
              <li key={product.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{product.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {product.sku} · {formatMoney(product.sellingPrice)} per {product.unit} · GST{' '}
                    {formatQuantity(product.gstRate)}%{product.hsnCode ? ` · HSN ${product.hsnCode}` : ''}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={added.includes(product.id) ? 'secondary' : 'default'}
                  onClick={() => {
                    onPick(product);
                    setAdded((current) => [...current, product.id]);
                  }}
                >
                  {added.includes(product.id) ? 'Add again' : 'Add'}
                </Button>
              </li>
            ))
          )}
        </ul>
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
