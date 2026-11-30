'use client';

import { CircleCheck } from 'lucide-react';
import { type CSSProperties } from 'react';
import { Field, FormMessage, SubmitButton, useActionForm } from '@/components/crm/form';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { ActionState } from '@/lib/action-state';
import type { PublicForm } from '@/lib/types';

interface Props {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
  fields: PublicForm['landing']['fields'];
  formToken: string;
  unit?: string;
  organizationName: string;
  /** CSS variables for the campaign accent colour (button background and text). */
  accentStyle?: CSSProperties;
  preview: boolean;
}

/** The public enquiry form: large touch targets, phone keyboards, inline validation messages. */
export function EnquiryForm({
  action,
  fields,
  formToken,
  unit,
  organizationName,
  accentStyle,
  preview,
}: Props) {
  const [state, onSubmit, pending] = useActionForm(action);
  const errors = state.fieldErrors ?? {};

  if (state.ok) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-4 text-center">
        <CircleCheck className="size-12 text-success" aria-hidden />
        <h2 className="text-xl font-semibold">Enquiry received</h2>
        <p className="text-muted-foreground">{state.message}</p>
        {state.details?.enquiryNumber ? (
          <p className="rounded-md bg-muted px-3 py-2 text-sm">
            Your reference number:{' '}
            <span className="font-mono font-semibold">{String(state.details.enquiryNumber)}</span>
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate={false}>
      {preview ? (
        <p className="rounded-md bg-warning/15 px-3 py-2 text-sm">
          Preview: this visit is not counted as a scan.
        </p>
      ) : null}
      <input type="hidden" name="formToken" value={formToken} />
      {/* Honeypot: hidden from people, filled in by spam bots. */}
      <div aria-hidden="true" className="sr-only">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <Field label="Your name" htmlFor="name" required error={errors.name}>
        <Input
          id="name"
          name="name"
          required
          autoComplete="name"
          maxLength={120}
          className="h-11 text-base"
          aria-invalid={!!errors.name}
        />
      </Field>
      <Field
        label="Mobile number"
        htmlFor="mobile"
        required
        error={errors.mobile}
        hint="We will call or WhatsApp you on this number"
      >
        <Input
          id="mobile"
          name="mobile"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          maxLength={20}
          className="h-11 text-base"
          aria-invalid={!!errors.mobile}
        />
      </Field>
      {fields.email ? (
        <Field label="E-mail" htmlFor="email" required={fields.emailRequired} error={errors.email}>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            required={fields.emailRequired}
            maxLength={254}
            className="h-11 text-base"
            aria-invalid={!!errors.email}
          />
        </Field>
      ) : null}
      {fields.company ? (
        <Field label="Company" htmlFor="companyName" error={errors.companyName}>
          <Input
            id="companyName"
            name="companyName"
            autoComplete="organization"
            maxLength={200}
            className="h-11 text-base"
          />
        </Field>
      ) : null}
      {fields.city ? (
        <Field label="City" htmlFor="city" error={errors.city}>
          <Input
            id="city"
            name="city"
            autoComplete="address-level2"
            maxLength={100}
            className="h-11 text-base"
          />
        </Field>
      ) : null}
      {fields.quantity ? (
        <Field label={`Quantity${unit ? ` (${unit})` : ''}`} htmlFor="quantity" error={errors.quantity}>
          <Input
            id="quantity"
            name="quantity"
            inputMode="decimal"
            maxLength={13}
            className="h-11 text-base"
            aria-invalid={!!errors.quantity}
          />
        </Field>
      ) : null}
      <Field label="Your requirement" htmlFor="message" error={errors.message}>
        <Textarea id="message" name="message" maxLength={2000} rows={3} className="text-base" />
      </Field>
      <div className="flex items-start gap-3">
        <Checkbox id="whatsappConsent" name="whatsappConsent" className="mt-0.5 size-5" />
        <Label htmlFor="whatsappConsent" className="leading-snug font-normal">
          Yes, {organizationName} may send me updates about my enquiry on WhatsApp. I can reply STOP at any
          time.
        </Label>
      </div>
      <FormMessage state={state} />
      <SubmitButton
        pending={pending}
        size="lg"
        className="h-12 w-full bg-[var(--accent-bg)] text-base text-[var(--accent-fg)] hover:bg-[var(--accent-bg)]/90"
        style={accentStyle}
      >
        Send enquiry
      </SubmitButton>
      <p className="text-center text-xs text-muted-foreground">
        Your details are used only to respond to this enquiry.
      </p>
    </form>
  );
}
