'use client';

import { Plus } from 'lucide-react';
import { useActionState, useState } from 'react';
import { Field, FormMessage, SubmitButton, type SelectOption } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { idle, type ActionState } from '@/lib/action-state';
import { AssignmentFields } from './campaign-form';

export function AddQrCodeDialog({
  action,
  executives,
  products,
}: {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
  executives: SelectOption[];
  products: SelectOption[];
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(async (previous: ActionState, form: FormData) => {
    const result = await action(previous, form);
    if (result.ok) setOpen(false);
    return result;
  }, idle);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Plus data-icon="inline-start" />
          Add QR code
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a QR code</DialogTitle>
          <DialogDescription>
            Each QR code has its own unique link, scan count and assignment rule, for example one per product or stall.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="flex flex-col gap-4">
          <Field label="Label" htmlFor="codeLabel" required error={state.fieldErrors?.label}>
            <Input id="codeLabel" name="label" required maxLength={150} placeholder="e.g. Spin bike display" />
          </Field>
          <AssignmentFields executives={executives} products={products} errors={state.fieldErrors ?? {}} />
          <FormMessage state={state.ok === false ? state : idle} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton>Create QR code</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
