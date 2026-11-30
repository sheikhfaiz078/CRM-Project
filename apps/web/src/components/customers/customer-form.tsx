'use client';

import Link from 'next/link';
import { Field, FormMessage, FormSelect, SubmitButton, useActionForm } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { ActionState } from '@/lib/action-state';
import { CUSTOMER_TYPE_LABELS, INDIAN_STATES } from '@/lib/format';
import type { Customer } from '@/lib/types';

const TYPE_OPTIONS = Object.entries(CUSTOMER_TYPE_LABELS).map(([value, label]) => ({ value, label }));
const STATE_OPTIONS = INDIAN_STATES.map((state) => ({
  value: state.code,
  label: `${state.code} ${state.name}`,
}));

/** Create or edit a customer. New customers can also get a contact person and addresses here. */
export function CustomerForm({
  action,
  customer,
  submitLabel,
  cancelHref,
}: {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
  customer?: Customer;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, onSubmit, pending] = useActionForm(action);
  const errors = state.fieldErrors ?? {};
  const duplicate =
    state.code === 'DUPLICATE_CUSTOMER'
      ? (state.details as { customerId?: string; customerNumber?: string; name?: string })
      : null;
  const creating = !customer;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Customer</CardTitle>
          <CardDescription>Name, type and how to reach the customer.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Customer name" htmlFor="name" required error={errors.name}>
            <Input
              id="name"
              name="name"
              required
              maxLength={200}
              defaultValue={customer?.name}
              aria-invalid={!!errors.name}
            />
          </Field>
          <Field label="Company name" htmlFor="companyName" error={errors.companyName}>
            <Input
              id="companyName"
              name="companyName"
              maxLength={200}
              defaultValue={customer?.companyName ?? ''}
            />
          </Field>
          <Field label="Customer type" htmlFor="customerType" error={errors.customerType}>
            <FormSelect
              id="customerType"
              name="customerType"
              options={TYPE_OPTIONS}
              defaultValue={customer?.customerType ?? 'b2b'}
            />
          </Field>
          <Field
            label="Mobile number"
            htmlFor="mobile"
            error={errors.mobile}
            hint="10-digit Indian number or with country code"
          >
            <Input
              id="mobile"
              name="mobile"
              type="tel"
              maxLength={20}
              defaultValue={customer?.mobileE164 ?? ''}
              aria-invalid={!!errors.mobile}
            />
          </Field>
          <Field label="WhatsApp number" htmlFor="whatsapp" error={errors.whatsapp}>
            <Input
              id="whatsapp"
              name="whatsapp"
              type="tel"
              maxLength={20}
              defaultValue={customer?.whatsappE164 ?? ''}
            />
          </Field>
          <Field label="E-mail address" htmlFor="email" error={errors.email}>
            <Input
              id="email"
              name="email"
              type="email"
              maxLength={254}
              defaultValue={customer?.email ?? ''}
              aria-invalid={!!errors.email}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Tax details</CardTitle>
          <CardDescription>A valid GSTIN also sets the state and PAN.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field label="GSTIN" htmlFor="gstin" error={errors.gstin}>
            <Input
              id="gstin"
              name="gstin"
              maxLength={15}
              className="uppercase"
              defaultValue={customer?.gstin ?? ''}
              aria-invalid={!!errors.gstin}
            />
          </Field>
          <Field label="PAN" htmlFor="pan" error={errors.pan} hint="Where required">
            <Input
              id="pan"
              name="pan"
              maxLength={10}
              className="uppercase"
              defaultValue={customer?.pan ?? ''}
            />
          </Field>
          <Field label="State" htmlFor="stateCode" error={errors.stateCode}>
            <FormSelect
              id="stateCode"
              name="stateCode"
              options={[{ value: 'none', label: 'Not set' }, ...STATE_OPTIONS]}
              defaultValue={customer?.stateCode ?? 'none'}
            />
          </Field>
        </CardContent>
      </Card>

      {creating ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="font-bold">Contact person</CardTitle>
              <CardDescription>Optional; more contacts can be added on the customer page.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="contact.name">
                <Input id="contact.name" name="contact.name" maxLength={120} />
              </Field>
              <Field label="Designation" htmlFor="contact.designation">
                <Input id="contact.designation" name="contact.designation" maxLength={100} />
              </Field>
              <Field label="Mobile" htmlFor="contact.mobile">
                <Input id="contact.mobile" name="contact.mobile" type="tel" maxLength={20} />
              </Field>
              <Field label="E-mail" htmlFor="contact.email">
                <Input id="contact.email" name="contact.email" type="email" maxLength={254} />
              </Field>
            </CardContent>
          </Card>
          {(['billing', 'shipping'] as const).map((kind) => (
            <Card key={kind}>
              <CardHeader>
                <CardTitle className="font-bold">
                  {kind === 'billing' ? 'Billing address' : 'Shipping address'}
                </CardTitle>
                <CardDescription>
                  {kind === 'billing'
                    ? 'Printed on quotations and invoices. Optional.'
                    : 'Where goods are delivered, if different. Optional.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <Field label="Address line 1" htmlFor={`${kind}.line1`} className="sm:col-span-2">
                  <Input id={`${kind}.line1`} name={`${kind}.line1`} maxLength={200} />
                </Field>
                <Field label="Address line 2" htmlFor={`${kind}.line2`} className="sm:col-span-2">
                  <Input id={`${kind}.line2`} name={`${kind}.line2`} maxLength={200} />
                </Field>
                <Field label="City" htmlFor={`${kind}.city`}>
                  <Input id={`${kind}.city`} name={`${kind}.city`} maxLength={100} />
                </Field>
                <Field label="PIN code" htmlFor={`${kind}.pincode`}>
                  <Input id={`${kind}.pincode`} name={`${kind}.pincode`} inputMode="numeric" maxLength={6} />
                </Field>
                <Field label="State" htmlFor={`${kind}.stateCode`} className="sm:col-span-2">
                  <FormSelect
                    id={`${kind}.stateCode`}
                    name={`${kind}.stateCode`}
                    options={STATE_OPTIONS}
                    placeholder="Choose a state"
                  />
                </Field>
              </CardContent>
            </Card>
          ))}
        </>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Notes</CardTitle>
        </CardHeader>
        <CardContent>
          <Textarea
            id="notes"
            name="notes"
            maxLength={2000}
            defaultValue={customer?.notes ?? ''}
            aria-label="Customer notes"
          />
        </CardContent>
      </Card>

      {duplicate ? (
        <div className="flex flex-col gap-2 rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm">
          <p>
            {state.message}:{' '}
            {duplicate.customerId ? (
              <Link
                href={`/customers/${duplicate.customerId}`}
                className="font-medium text-brand-text hover:underline"
              >
                {duplicate.customerNumber} {duplicate.name}
              </Link>
            ) : null}
          </p>
          <div className="flex items-center gap-2">
            <Checkbox id="allowDuplicate" name="allowDuplicate" />
            <Label htmlFor="allowDuplicate" className="font-normal">
              This is a different customer; save anyway
            </Label>
          </div>
        </div>
      ) : (
        <FormMessage state={state} />
      )}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
        <Button asChild variant="ghost">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
