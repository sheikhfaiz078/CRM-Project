'use client';

import { useRef } from 'react';
import { Field, FormMessage, FormSelect, SubmitButton, useActionForm } from '@/components/crm/form';
import { Textarea } from '@/components/ui/textarea';
import type { ActionState } from '@/lib/action-state';

const TYPES = [
  { value: 'note', label: 'Note' },
  { value: 'call', label: 'Call' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'email', label: 'E-mail' },
  { value: 'whatsapp', label: 'WhatsApp' },
];

/** Adds a note or logs a call/meeting on the lead timeline. */
export function ActivityForm({
  action,
}: {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, onSubmit, pending] = useActionForm(async (previous: ActionState, form: FormData) => {
    const result = await action(previous, form);
    if (result.ok) formRef.current?.reset();
    return result;
  });
  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Field label="Type" htmlFor="activityType">
          <FormSelect id="activityType" name="type" options={TYPES} defaultValue="note" />
        </Field>
        <Field label="Details" htmlFor="summary" required error={state.fieldErrors?.summary}>
          <Textarea
            id="summary"
            name="summary"
            required
            maxLength={2000}
            rows={2}
            placeholder="e.g. Called the customer, wants a demo on Monday"
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FormMessage state={state} />
        <SubmitButton pending={pending} size="sm" className="ml-auto">
          Add to timeline
        </SubmitButton>
      </div>
    </form>
  );
}
