'use client';

import Link from 'next/link';
import { useState } from 'react';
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
import { CAMPAIGN_CHANNEL_LABELS } from '@/lib/format';
import type { Campaign } from '@/lib/types';

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

const CHANNELS = Object.entries(CAMPAIGN_CHANNEL_LABELS).map(([value, label]) => ({ value, label }));
export const ASSIGNMENT_OPTIONS: SelectOption[] = [
  { value: 'round_robin', label: 'Round-robin across sales executives' },
  { value: 'fixed', label: 'Always the same executive' },
  { value: 'manual', label: 'Leave unassigned (a manager assigns)' },
];

function Toggle({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={name} name={name} defaultChecked={defaultChecked} />
      <Label htmlFor={name} className="font-normal">
        {label}
      </Label>
    </div>
  );
}

/** Assignment rule for a QR code (used for the main code and for extra codes). */
export function AssignmentFields({
  executives,
  products,
  errors,
}: {
  executives: SelectOption[];
  products: SelectOption[];
  errors: Record<string, string>;
}) {
  const [mode, setMode] = useState('round_robin');
  return (
    <>
      <Field
        label="Product"
        htmlFor="productId"
        hint="Makes the QR code product-specific; its details show on the landing page"
      >
        <FormSelect
          id="productId"
          name="productId"
          defaultValue="none"
          options={[{ value: 'none', label: 'No specific product' }, ...products]}
        />
      </Field>
      <Field label="Who gets the enquiries" htmlFor="assignmentMode" error={errors.assignmentMode}>
        <FormSelect
          id="assignmentMode"
          name="assignmentMode"
          options={ASSIGNMENT_OPTIONS}
          value={mode}
          onValueChange={setMode}
        />
      </Field>
      {mode === 'fixed' ? (
        <Field label="Executive" htmlFor="fixedAssigneeId" required error={errors.fixedAssigneeId}>
          <FormSelect
            id="fixedAssigneeId"
            name="fixedAssigneeId"
            options={executives}
            placeholder="Choose an executive"
            required
          />
        </Field>
      ) : null}
    </>
  );
}

/** Create a campaign (with its main QR code) or edit an existing campaign's details and landing page. */
export function CampaignForm({
  action,
  campaign,
  executives,
  products,
}: {
  action: Action;
  campaign?: Campaign;
  executives: SelectOption[];
  products: SelectOption[];
}) {
  const [state, onSubmit, pending] = useActionForm(action);
  const errors = state.fieldErrors ?? {};
  // Initial value of the admin-chosen landing page colour (stored data, not app styling).
  const [color, setColor] = useState(campaign?.brandColor ?? '#1D4ED8'); // ds-allow-hardcode
  const creating = !campaign;

  return (
    <form onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Campaign</CardTitle>
          <CardDescription>Where the QR code is used and when it is live.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field label="Name" htmlFor="name" required error={errors.name}>
            <Input
              id="name"
              name="name"
              required
              maxLength={150}
              defaultValue={campaign?.name}
              aria-invalid={!!errors.name}
            />
          </Field>
          <Field label="Channel" htmlFor="channel">
            <FormSelect
              id="channel"
              name="channel"
              options={CHANNELS}
              defaultValue={campaign?.channel ?? 'exhibition'}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts on" htmlFor="startsOn" error={errors.startsOn}>
              <Input
                id="startsOn"
                name="startsOn"
                type="date"
                defaultValue={campaign?.startsOn?.slice(0, 10)}
              />
            </Field>
            <Field
              label="Ends on"
              htmlFor="endsOn"
              error={errors.endsOn}
              hint="The QR code stops working after this date"
            >
              <Input id="endsOn" name="endsOn" type="date" defaultValue={campaign?.endsOn?.slice(0, 10)} />
            </Field>
          </div>
          <Field label="Internal notes" htmlFor="description" error={errors.description}>
            <Textarea
              id="description"
              name="description"
              maxLength={1000}
              defaultValue={campaign?.description ?? ''}
            />
          </Field>
          {creating ? (
            <>
              <p className="pt-2 text-sm font-medium">Main QR code</p>
              <Field label="Label" htmlFor="label" hint="e.g. Stall standee, brochure back page">
                <Input id="label" name="label" maxLength={150} defaultValue="Main QR code" />
              </Field>
              <AssignmentFields executives={executives} products={products} errors={errors} />
            </>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Landing page and form</CardTitle>
          <CardDescription>What people see after scanning, on their phone.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field
            label="Headline"
            htmlFor="landingTitle"
            hint="Defaults to the campaign name"
            error={errors.landingTitle}
          >
            <Input
              id="landingTitle"
              name="landingTitle"
              maxLength={150}
              defaultValue={campaign?.landingTitle ?? ''}
            />
          </Field>
          <Field label="Introduction" htmlFor="landingDescription" error={errors.landingDescription}>
            <Textarea
              id="landingDescription"
              name="landingDescription"
              maxLength={2000}
              rows={3}
              defaultValue={campaign?.landingDescription ?? ''}
            />
          </Field>
          <Field
            label="Thank-you message"
            htmlFor="thankYouMessage"
            hint="Shown after a successful enquiry"
            error={errors.thankYouMessage}
          >
            <Textarea
              id="thankYouMessage"
              name="thankYouMessage"
              maxLength={500}
              rows={2}
              defaultValue={campaign?.thankYouMessage ?? ''}
            />
          </Field>
          <Field label="Accent colour" htmlFor="brandColorPicker" error={errors.brandColor}>
            <div className="flex items-center gap-2">
              <Input
                id="brandColorPicker"
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value.toUpperCase())}
                className="h-9 w-14 p-1"
                aria-label="Pick accent colour"
              />
              <Input
                name="brandColor"
                value={color}
                onChange={(event) => setColor(event.target.value)}
                maxLength={7}
                className="w-28 font-mono"
                aria-label="Accent colour hex value"
              />
            </div>
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">
              Form fields (name and mobile are always asked)
            </legend>
            <Toggle name="askCompany" label="Company name" defaultChecked={campaign?.askCompany ?? true} />
            <Toggle name="askEmail" label="E-mail address" defaultChecked={campaign?.askEmail ?? true} />
            <Toggle
              name="requireEmail"
              label="E-mail is required"
              defaultChecked={campaign?.requireEmail ?? false}
            />
            <Toggle name="askCity" label="City" defaultChecked={campaign?.askCity ?? true} />
            <Toggle name="askQuantity" label="Quantity" defaultChecked={campaign?.askQuantity ?? false} />
          </fieldset>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-3 lg:col-span-2">
        <FormMessage state={state} />
        <div className="flex gap-2">
          <SubmitButton pending={pending}>
            {creating ? 'Create campaign and QR code' : 'Save changes'}
          </SubmitButton>
          {creating ? (
            <Button asChild variant="outline">
              <Link href="/qr-campaigns">Cancel</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  );
}
