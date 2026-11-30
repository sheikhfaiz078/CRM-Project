'use client';

import {
  ArrowRightLeft,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  Flag,
  UserPlus,
  UserRoundCheck,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { DateTimeField } from '@/components/crm/date-time-field';
import {
  Field,
  FormMessage,
  FormSelect,
  SubmitButton,
  type SelectOption,
  useActionForm,
} from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { idle, type ActionState } from '@/lib/action-state';
import { CHANNEL_LABELS, PRIORITY_LABELS, STATUS_LABELS } from '@/lib/format';
import type { LeadStatus } from '@/lib/types';

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

const STATUS_OPTIONS: SelectOption[] = (Object.keys(STATUS_LABELS) as LeadStatus[])
  .filter((status) => status !== 'new')
  .map((status) => ({ value: status, label: STATUS_LABELS[status] }));
const CHANNEL_OPTIONS = Object.entries(CHANNEL_LABELS).map(([value, label]) => ({ value, label }));
const PRIORITY_OPTIONS = Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }));

/** A dialog whose form closes itself when the Server Action succeeds. */
function ActionDialog({
  title,
  description,
  trigger,
  action,
  submitLabel,
  children,
}: {
  title: string;
  description?: string;
  trigger: ReactNode;
  action: Action;
  submitLabel: string;
  children: (state: ActionState) => ReactNode;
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {children(state)}
          <FormMessage state={state.ok === false ? state : idle} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StatusDialog({ action, current }: { action: Action; current: LeadStatus }) {
  const [status, setStatus] = useState<string>(current === 'new' ? 'contacted' : current);
  return (
    <ActionDialog
      title="Update lead status"
      description="Status changes are recorded on the lead timeline."
      action={action}
      submitLabel="Save status"
      trigger={
        <Button variant="outline">
          <Flag data-icon="inline-start" />
          Change status
        </Button>
      }
    >
      {(state) => (
        <>
          <Field label="Status" htmlFor="status" required error={state.fieldErrors?.status}>
            <FormSelect
              id="status"
              name="status"
              options={STATUS_OPTIONS}
              value={status}
              onValueChange={setStatus}
            />
          </Field>
          {status === 'lost' ? (
            <Field
              label="Why was it lost?"
              htmlFor="lostReason"
              required
              error={state.fieldErrors?.lostReason}
            >
              <Textarea
                id="lostReason"
                name="lostReason"
                required
                maxLength={500}
                placeholder="e.g. Chose a competitor on price"
              />
            </Field>
          ) : null}
          <Field
            label="Note"
            htmlFor="note"
            hint="Optional; shown on the timeline"
            error={state.fieldErrors?.note}
          >
            <Textarea id="note" name="note" maxLength={2000} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

export function AssignDialog({ action, executives }: { action: Action; executives: SelectOption[] }) {
  return (
    <ActionDialog
      title="Assign lead"
      description="The executive is notified immediately."
      action={action}
      submitLabel="Assign"
      trigger={
        <Button>
          <UserPlus data-icon="inline-start" />
          Assign
        </Button>
      }
    >
      {(state) => (
        <>
          <Field
            label="Executive"
            htmlFor="userId"
            required
            error={
              state.fieldErrors?.userId ?? (state.code === 'INVALID_ASSIGNEE' ? state.message : undefined)
            }
          >
            <FormSelect
              id="userId"
              name="userId"
              options={executives}
              placeholder="Choose an executive"
              required
            />
          </Field>
          <Field
            label="Note for the executive"
            htmlFor="note"
            hint="Optional"
            error={state.fieldErrors?.note}
          >
            <Textarea id="note" name="note" maxLength={500} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

export function TransferDialog({
  action,
  executives,
  currentOwner,
}: {
  action: Action;
  executives: SelectOption[];
  currentOwner: string;
}) {
  return (
    <ActionDialog
      title="Transfer lead"
      description={`Currently owned by ${currentOwner}. Ownership history and the reason are kept, and both executives are notified.`}
      action={action}
      submitLabel="Transfer"
      trigger={
        <Button variant="outline">
          <ArrowRightLeft data-icon="inline-start" />
          Transfer
        </Button>
      }
    >
      {(state) => (
        <>
          <Field label="New executive" htmlFor="toUserId" required error={state.fieldErrors?.toUserId}>
            <FormSelect
              id="toUserId"
              name="toUserId"
              options={executives}
              placeholder="Choose an executive"
              required
            />
          </Field>
          <Field
            label="Reason for the transfer"
            htmlFor="reason"
            required
            hint="At least 10 characters"
            error={state.fieldErrors?.reason}
          >
            <Textarea
              id="reason"
              name="reason"
              required
              minLength={10}
              maxLength={1000}
              placeholder="e.g. Covers the Pune territory"
            />
          </Field>
          <Field
            label="Remarks"
            htmlFor="remarks"
            hint="Optional, kept with the transfer record"
            error={state.fieldErrors?.remarks}
          >
            <Textarea
              id="remarks"
              name="remarks"
              maxLength={1000}
              placeholder="e.g. Customer prefers calls after 5 pm"
            />
          </Field>
          <div className="flex items-center gap-2">
            <Checkbox id="transferFollowUps" name="transferFollowUps" defaultChecked />
            <Label htmlFor="transferFollowUps" className="font-normal">
              Move pending follow-ups to the new executive
            </Label>
          </div>
        </>
      )}
    </ActionDialog>
  );
}

export function ScheduleFollowUpDialog({ action }: { action: Action }) {
  return (
    <ActionDialog
      title="Schedule a follow-up"
      description="You will get an in-app reminder shortly before it is due."
      action={action}
      submitLabel="Schedule"
      trigger={
        <Button size="sm">
          <CalendarPlus data-icon="inline-start" />
          Schedule follow-up
        </Button>
      }
    >
      {(state) => (
        <>
          <Field label="Due" htmlFor="dueAtLocal" required error={state.fieldErrors?.dueAt}>
            <DateTimeField id="dueAtLocal" name="dueAt" invalid={Boolean(state.fieldErrors?.dueAt)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Channel" htmlFor="channel">
              <FormSelect id="channel" name="channel" options={CHANNEL_OPTIONS} defaultValue="call" />
            </Field>
            <Field label="Priority" htmlFor="priority">
              <FormSelect id="priority" name="priority" options={PRIORITY_OPTIONS} defaultValue="medium" />
            </Field>
          </div>
          <Field label="What to discuss" htmlFor="remarks" error={state.fieldErrors?.remarks}>
            <Textarea id="remarks" name="remarks" maxLength={2000} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

export function CompleteFollowUpDialog({ action }: { action: Action }) {
  return (
    <ActionDialog
      title="Complete follow-up"
      action={action}
      submitLabel="Mark done"
      trigger={
        <Button size="sm" variant="outline">
          <CalendarCheck data-icon="inline-start" />
          Done
        </Button>
      }
    >
      {(state) => (
        <>
          <Field label="Outcome" htmlFor="outcome" required error={state.fieldErrors?.outcome}>
            <Textarea
              id="outcome"
              name="outcome"
              required
              minLength={2}
              maxLength={2000}
              placeholder="What happened?"
            />
          </Field>
          <Field label="Move the lead to" htmlFor="leadStatus" hint="Optional">
            <FormSelect
              id="leadStatus"
              name="leadStatus"
              defaultValue="none"
              options={[
                { value: 'none', label: 'Keep current status' },
                ...STATUS_OPTIONS.filter((o) => !['assigned', 'lost'].includes(o.value)),
              ]}
            />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

export function RescheduleFollowUpDialog({ action }: { action: Action }) {
  return (
    <ActionDialog
      title="Reschedule follow-up"
      description="A fresh reminder is sent before the new time."
      action={action}
      submitLabel="Reschedule"
      trigger={
        <Button size="sm" variant="ghost">
          <CalendarClock data-icon="inline-start" />
          Reschedule
        </Button>
      }
    >
      {(state) => (
        <>
          <Field label="New time" htmlFor="newDueLocal" required error={state.fieldErrors?.dueAt}>
            <DateTimeField id="newDueLocal" name="dueAt" />
          </Field>
          <Field label="Reason" htmlFor="reason" hint="Optional" error={state.fieldErrors?.reason}>
            <Textarea id="reason" name="reason" maxLength={500} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

export function ConvertLeadDialog({ action }: { action: Action }) {
  return (
    <ActionDialog
      title="Create customer from this lead"
      description="Creates a customer with the lead's contact details and links them; the lead history is kept."
      action={action}
      submitLabel="Create customer"
      trigger={
        <Button variant="outline">
          <UserRoundCheck data-icon="inline-start" />
          Convert to customer
        </Button>
      }
    >
      {(state) => (
        <>
          {state.code === 'DUPLICATE_CUSTOMER' ? (
            <div className="flex items-center gap-2">
              <Checkbox id="allowDuplicate" name="allowDuplicate" />
              <Label htmlFor="allowDuplicate" className="font-normal">
                Create a separate customer anyway
              </Label>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">You can edit the customer afterwards.</p>
          )}
        </>
      )}
    </ActionDialog>
  );
}
