'use client';

import Link from 'next/link';
import {
  Field,
  FormMessage,
  FormSelect,
  SubmitButton,
  type SelectOption,
  useActionForm,
} from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { ActionState } from '@/lib/action-state';
import { INDIAN_STATES, PRIORITY_LABELS } from '@/lib/format';

const SOURCES = [
  { value: 'manual', label: 'Walk-in / phone call' },
  { value: 'website', label: 'Website' },
  { value: 'referral', label: 'Referral' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'other', label: 'Other' },
];

export function NewLeadForm({
  action,
  products,
  executives,
}: {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
  products: SelectOption[];
  /** Only present when the user may assign leads to others. */
  executives: SelectOption[] | null;
}) {
  const [state, onSubmit, pending] = useActionForm(action);
  const errors = state.fieldErrors ?? {};
  const duplicate =
    state.code === 'DUPLICATE_LEAD' ? (state.details as { leadId?: string; leadNumber?: string }) : null;

  return (
    <form onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-3">
      <div className="flex flex-col gap-6 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Contact</CardTitle>
            <CardDescription>A mobile number or e-mail address is required.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact name" htmlFor="contactName" required error={errors.contactName}>
              <Input
                id="contactName"
                name="contactName"
                required
                maxLength={120}
                autoComplete="off"
                aria-invalid={!!errors.contactName}
              />
            </Field>
            <Field label="Company" htmlFor="companyName" error={errors.companyName}>
              <Input id="companyName" name="companyName" maxLength={200} />
            </Field>
            <Field
              label="Mobile"
              htmlFor="mobile"
              error={errors.mobile}
              hint="10-digit Indian numbers are fine"
            >
              <Input
                id="mobile"
                name="mobile"
                type="tel"
                inputMode="tel"
                maxLength={20}
                aria-invalid={!!errors.mobile}
              />
            </Field>
            <Field
              label="WhatsApp number"
              htmlFor="whatsapp"
              error={errors.whatsapp}
              hint="If different from mobile"
            >
              <Input
                id="whatsapp"
                name="whatsapp"
                type="tel"
                inputMode="tel"
                maxLength={20}
                aria-invalid={!!errors.whatsapp}
              />
            </Field>
            <Field label="E-mail" htmlFor="email" error={errors.email}>
              <Input id="email" name="email" type="email" maxLength={254} aria-invalid={!!errors.email} />
            </Field>
            <Field label="City" htmlFor="city" error={errors.city}>
              <Input id="city" name="city" maxLength={100} />
            </Field>
            <Field label="State" htmlFor="stateCode" error={errors.stateCode}>
              <FormSelect
                id="stateCode"
                name="stateCode"
                defaultValue="none"
                options={[
                  { value: 'none', label: 'Not specified' },
                  ...INDIAN_STATES.map((s) => ({ value: s.code, label: s.name })),
                ]}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Requirement</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Product" htmlFor="productId" error={errors.productId}>
              <FormSelect
                id="productId"
                name="productId"
                defaultValue="none"
                options={[{ value: 'none', label: 'Not decided' }, ...products]}
              />
            </Field>
            <Field label="Quantity" htmlFor="quantity" error={errors.quantity}>
              <Input
                id="quantity"
                name="quantity"
                inputMode="decimal"
                maxLength={13}
                aria-invalid={!!errors.quantity}
              />
            </Field>
            <Field label="Estimated value (₹)" htmlFor="estimatedValue" error={errors.estimatedValue}>
              <Input
                id="estimatedValue"
                name="estimatedValue"
                inputMode="decimal"
                maxLength={15}
                aria-invalid={!!errors.estimatedValue}
              />
            </Field>
            <Field label="Details" htmlFor="requirement" error={errors.requirement} className="sm:col-span-2">
              <Textarea
                id="requirement"
                name="requirement"
                maxLength={2000}
                rows={4}
                placeholder="What does the customer need?"
              />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Lead details</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field label="Source" htmlFor="source">
              <FormSelect id="source" name="source" defaultValue="manual" options={SOURCES} />
            </Field>
            <Field label="Priority" htmlFor="priority">
              <FormSelect
                id="priority"
                name="priority"
                defaultValue="medium"
                options={Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }))}
              />
            </Field>
            {executives ? (
              <Field
                label="Assign to"
                htmlFor="assignedToId"
                hint="Leave as yourself or choose an executive"
                error={errors.assignedToId}
              >
                <FormSelect
                  id="assignedToId"
                  name="assignedToId"
                  defaultValue="none"
                  options={[{ value: 'none', label: 'Me / leave unassigned' }, ...executives]}
                />
              </Field>
            ) : null}
          </CardContent>
        </Card>

        {duplicate ? (
          <Card className="border-warning">
            <CardContent className="flex flex-col gap-3 text-sm">
              <p>
                An open lead{' '}
                {duplicate.leadId ? (
                  <Link className="font-medium text-primary underline" href={`/leads/${duplicate.leadId}`}>
                    {duplicate.leadNumber}
                  </Link>
                ) : null}{' '}
                already has this mobile number or e-mail address.
              </p>
              <div className="flex items-center gap-2">
                <Checkbox id="allowDuplicate" name="allowDuplicate" />
                <Label htmlFor="allowDuplicate" className="font-normal">
                  Create a new lead anyway
                </Label>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <FormMessage state={state} />
        <div className="flex gap-2">
          <SubmitButton pending={pending} className="flex-1">
            Create lead
          </SubmitButton>
          <Button asChild variant="outline">
            <Link href="/leads">Cancel</Link>
          </Button>
        </div>
      </div>
    </form>
  );
}
