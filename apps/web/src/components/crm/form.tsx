'use client';

import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { startTransition, useActionState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
// Radix listbox (custom styled), not the native control; aliased so tooling does not mistake it for one.
import {
  Select as ListboxRoot,
  SelectContent as ListboxContent,
  SelectItem as ListboxItem,
  SelectTrigger as ListboxTrigger,
  SelectValue as ListboxValue,
} from '@/components/ui/select';
import { idle, type ActionState } from '@/lib/action-state';
import { cn } from '@/lib/utils';

/**
 * Runs a Server Action from a form's submit event. Unlike `<form action>`, React does not clear the
 * fields afterwards, so people keep what they typed when the server reports a validation error.
 * Returns the action state, the submit handler and whether the action is running.
 */
export function useActionForm(
  action: (previous: ActionState, form: FormData) => Promise<ActionState>,
): [ActionState, (event: FormEvent<HTMLFormElement>) => void, boolean] {
  const [state, dispatch, pending] = useActionState(action, idle);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  };
  return [state, onSubmit, pending];
}

/** A labelled form control with an optional hint and the API's validation message. */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden>
            *
          </span>
        ) : null}
      </Label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

/**
 * Select that submits with its form (`name`). Radix Select cannot hold an empty value, so "no
 * choice" options use a sentinel such as "all" or "none" that the Server Action ignores.
 */
export function FormSelect({
  id,
  name,
  options,
  defaultValue,
  value,
  onValueChange,
  placeholder,
  required,
  disabled,
  invalid,
  className,
}: {
  id: string;
  name: string;
  options: SelectOption[];
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  return (
    <ListboxRoot
      name={name}
      defaultValue={defaultValue}
      value={value}
      onValueChange={onValueChange}
      required={required}
      disabled={disabled}
    >
      <ListboxTrigger
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        className={cn('h-9 w-full', className)}
      >
        <ListboxValue placeholder={placeholder} />
      </ListboxTrigger>
      <ListboxContent>
        {options.map((option) => (
          <ListboxItem key={option.value} value={option.value}>
            {option.label}
          </ListboxItem>
        ))}
      </ListboxContent>
    </ListboxRoot>
  );
}

/** Submit button with a spinner; `pending` comes from useActionForm (or from a plain `<form action>`). */
export function SubmitButton({
  children,
  pending: pendingProp,
  ...props
}: ComponentProps<typeof Button> & { pending?: boolean }) {
  const status = useFormStatus();
  const pending = pendingProp ?? status.pending;
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-busy={pending || undefined} {...props}>
      {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
      {children}
    </Button>
  );
}

/** The success or error message returned by a Server Action. */
export function FormMessage({ state }: { state: ActionState }) {
  if (state.ok === null || !state.message) {
    return null;
  }
  return (
    <p
      role={state.ok ? 'status' : 'alert'}
      className={cn(
        'flex items-start gap-2 rounded-md px-3 py-2 text-sm',
        state.ok ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive',
      )}
    >
      {state.ok ? (
        <CircleCheck className="mt-0.5 size-4 shrink-0" />
      ) : (
        <CircleAlert className="mt-0.5 size-4 shrink-0" />
      )}
      {state.message}
    </p>
  );
}
