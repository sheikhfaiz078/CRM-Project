'use client';

import { useState, type ReactNode } from 'react';
import { FormMessage, SubmitButton, useActionForm } from '@/components/crm/form';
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
import { idle, type ActionState } from '@/lib/action-state';

export type FormAction = (previous: ActionState, form: FormData) => Promise<ActionState>;

/** A dialog whose form closes itself when the Server Action succeeds. */
export function ActionDialog({
  title,
  description,
  trigger,
  action,
  submitLabel,
  destructive,
  wide,
  children,
}: {
  title: string;
  description?: string;
  trigger: ReactNode;
  action: FormAction;
  submitLabel: string;
  destructive?: boolean;
  /** Wider dialog for longer forms. */
  wide?: boolean;
  children?: (state: ActionState) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useActionForm(async (previous: ActionState, form: FormData) => {
    const result = await action(previous, form);
    if (result.ok) setOpen(false);
    return result;
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {children?.(state)}
          <FormMessage state={state.ok === false ? state : idle} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            {destructive ? (
              <Button type="submit" variant="destructive" disabled={pending}>
                {submitLabel}
              </Button>
            ) : (
              <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
