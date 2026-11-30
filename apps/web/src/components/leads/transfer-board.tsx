'use client';

import { ArrowRightLeft, CircleAlert, CircleCheck, UsersRound } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { LeadStatusBadge, SourceBadge } from '@/components/crm/badges';
import {
  Field,
  FormMessage,
  FormSelect,
  SubmitButton,
  type SelectOption,
  useActionForm,
} from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { idle, type ActionState } from '@/lib/action-state';
import type { LeadSource, LeadStatus, UserRef } from '@/lib/types';

export interface TransferRow {
  id: string;
  leadNumber: string;
  contactName: string;
  companyName: string | null;
  status: LeadStatus;
  source: LeadSource;
  campaign: string | null;
  assignedTo: UserRef | null;
  enquiryDate: string;
}

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Lead table for transfers: tick leads (or use a row's Transfer button), choose the new executive
 * and reason, review the summary, then confirm. The API moves all selected leads or none.
 */
export function TransferBoard({
  rows,
  executives,
  action,
}: {
  rows: TransferRow[];
  executives: SelectOption[];
  action: Action;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialogLeads, setDialogLeads] = useState<TransferRow[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const transferable = rows.filter((row) => row.assignedTo);
  const allSelected = transferable.length > 0 && transferable.every((row) => selected.has(row.id));

  const toggle = (id: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-3">
      {notice ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm font-medium"
        >
          <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
          {notice}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <p className="text-sm">
          <span className="font-semibold">{selected.size}</span>{' '}
          <span className="text-muted-foreground">
            {selected.size === 1 ? 'lead selected' : 'leads selected'} of {rows.length} on this page
          </span>
        </p>
        <div className="flex gap-2">
          {selected.size > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          ) : null}
          <Button
            size="sm"
            disabled={selected.size === 0}
            onClick={() => {
              setNotice(null);
              setDialogLeads(rows.filter((row) => selected.has(row.id)));
            }}
          >
            <UsersRound data-icon="inline-start" />
            Transfer selected
          </Button>
        </div>
      </div>

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all transferable leads on this page"
                  checked={allSelected}
                  onCheckedChange={(value) =>
                    setSelected(value === true ? new Set(transferable.map((row) => row.id)) : new Set())
                  }
                />
              </TableHead>
              <TableHead>Lead</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Current executive</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Enquiry date</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} data-state={selected.has(row.id) ? 'selected' : undefined}>
                <TableCell>
                  <Checkbox
                    aria-label={`Select ${row.leadNumber}`}
                    disabled={!row.assignedTo}
                    checked={selected.has(row.id)}
                    onCheckedChange={(value) => toggle(row.id, value === true)}
                  />
                </TableCell>
                <TableCell>
                  <Link href={`/leads/${row.id}`} className="font-medium text-brand-text hover:underline">
                    {row.leadNumber}
                  </Link>
                </TableCell>
                <TableCell>
                  <div className="font-medium">{row.contactName}</div>
                  {row.companyName ? (
                    <div className="text-sm text-muted-foreground">{row.companyName}</div>
                  ) : null}
                </TableCell>
                <TableCell>
                  {row.assignedTo?.name ?? <span className="text-muted-foreground">Unassigned</span>}
                </TableCell>
                <TableCell>
                  <LeadStatusBadge status={row.status} />
                </TableCell>
                <TableCell>
                  <SourceBadge source={row.source} campaign={row.campaign} />
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{row.enquiryDate}</TableCell>
                <TableCell className="text-right">
                  {row.assignedTo ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setNotice(null);
                        setDialogLeads([row]);
                      }}
                    >
                      <ArrowRightLeft data-icon="inline-start" />
                      Transfer
                    </Button>
                  ) : (
                    <Link href={`/leads/${row.id}`} className="text-sm text-muted-foreground hover:underline">
                      Assign first
                    </Link>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {dialogLeads ? (
        <TransferDialog
          leads={dialogLeads}
          executives={executives}
          action={action}
          onClose={(message) => {
            setDialogLeads(null);
            if (message) {
              setSelected(new Set());
              setNotice(message);
            }
          }}
        />
      ) : null}
    </div>
  );
}

function TransferDialog({
  leads,
  executives,
  action,
  onClose,
}: {
  leads: TransferRow[];
  executives: SelectOption[];
  action: Action;
  /** Called with the success message after a transfer, or without one when cancelled. */
  onClose: (message?: string) => void;
}) {
  const [step, setStep] = useState<'details' | 'review'>('details');
  const [draft, setDraft] = useState({ toUserId: '', reason: '', remarks: '', transferFollowUps: true });
  const [state, onSubmit, pending] = useActionForm(async (previous: ActionState, form: FormData) => {
    const result = await action(previous, form);
    if (result.ok) onClose(result.message ?? 'Transfer completed');
    return result;
  });

  // Everyone who currently owns one of the leads, with how many each.
  const owners = useMemo(() => {
    const counts = new Map<string, { name: string; count: number }>();
    for (const lead of leads) {
      if (!lead.assignedTo) continue;
      const entry = counts.get(lead.assignedTo.id) ?? { name: lead.assignedTo.name, count: 0 };
      entry.count += 1;
      counts.set(lead.assignedTo.id, entry);
    }
    return [...counts.entries()];
  }, [leads]);
  const singleOwner = owners.length === 1 ? owners[0][0] : undefined;
  const targets = executives.filter((option) => !(singleOwner && option.value === singleOwner));
  const target = executives.find((option) => option.value === draft.toUserId)?.label;
  const reasonOk = draft.reason.trim().length >= 10;
  const label = leads.length === 1 ? `lead ${leads[0].leadNumber}` : `${leads.length} leads`;

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{step === 'details' ? `Transfer ${label}` : 'Confirm the transfer'}</DialogTitle>
          <DialogDescription>
            {step === 'details'
              ? 'Ownership history, activities, follow-ups and quotations stay with each lead.'
              : 'Check the details. All selected leads move together, or none do.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {leads.map((lead) => (
            <input key={lead.id} type="hidden" name="leadIds" value={lead.id} />
          ))}
          {singleOwner ? <input type="hidden" name="fromUserId" value={singleOwner} /> : null}
          <input type="hidden" name="toUserId" value={draft.toUserId} />
          <input type="hidden" name="reason" value={draft.reason} />
          <input type="hidden" name="remarks" value={draft.remarks} />
          {draft.transferFollowUps ? <input type="hidden" name="transferFollowUps" value="on" /> : null}

          {step === 'details' ? (
            <>
              <div className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">
                <p className="font-medium">Currently owned by</p>
                <ul className="mt-1 text-muted-foreground">
                  {owners.map(([id, owner]) => (
                    <li key={id}>
                      {owner.name}: {owner.count} {owner.count === 1 ? 'lead' : 'leads'}
                    </li>
                  ))}
                </ul>
              </div>
              <Field
                label="New executive"
                htmlFor="toUserIdChoice"
                required
                error={state.fieldErrors?.toUserId}
              >
                <FormSelect
                  id="toUserIdChoice"
                  name="toUserIdChoice"
                  options={targets}
                  value={draft.toUserId || undefined}
                  onValueChange={(value) => setDraft((d) => ({ ...d, toUserId: value }))}
                  placeholder="Choose an executive"
                />
              </Field>
              <Field
                label="Reason for the transfer"
                htmlFor="reasonInput"
                required
                hint="At least 10 characters"
                error={state.fieldErrors?.reason}
              >
                <Textarea
                  id="reasonInput"
                  maxLength={1000}
                  value={draft.reason}
                  onChange={(event) => setDraft((d) => ({ ...d, reason: event.target.value }))}
                  placeholder="e.g. Executive on leave; covers the Pune territory"
                />
              </Field>
              <Field label="Remarks" htmlFor="remarksInput" hint="Optional, kept with each transfer record">
                <Textarea
                  id="remarksInput"
                  maxLength={1000}
                  value={draft.remarks}
                  onChange={(event) => setDraft((d) => ({ ...d, remarks: event.target.value }))}
                />
              </Field>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="moveFollowUps"
                  checked={draft.transferFollowUps}
                  onCheckedChange={(value) => setDraft((d) => ({ ...d, transferFollowUps: value === true }))}
                />
                <Label htmlFor="moveFollowUps" className="font-normal">
                  Move pending follow-ups to the new executive
                </Label>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onClose()}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!draft.toUserId || !reasonOk}
                  onClick={() => setStep('review')}
                >
                  Review transfer
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border px-4 py-3 text-sm">
                <dt className="text-muted-foreground">Leads</dt>
                <dd className="font-medium">
                  {leads.length <= 6
                    ? leads.map((lead) => lead.leadNumber).join(', ')
                    : `${leads.length} leads (${leads
                        .slice(0, 5)
                        .map((lead) => lead.leadNumber)
                        .join(', ')} and more)`}
                </dd>
                <dt className="text-muted-foreground">From</dt>
                <dd>{owners.map(([, owner]) => owner.name).join(', ')}</dd>
                <dt className="text-muted-foreground">To</dt>
                <dd className="font-medium">{target}</dd>
                <dt className="text-muted-foreground">Reason</dt>
                <dd>{draft.reason}</dd>
                {draft.remarks ? (
                  <>
                    <dt className="text-muted-foreground">Remarks</dt>
                    <dd>{draft.remarks}</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">Follow-ups</dt>
                <dd>
                  {draft.transferFollowUps ? 'Pending follow-ups move too' : 'Stay with the current owner'}
                </dd>
              </dl>
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                {target} and the current {owners.length === 1 ? 'owner are' : 'owners are'} notified.
              </p>
              <FormMessage state={state.ok === false ? state : idle} />
              {state.ok === false && state.fieldErrors ? (
                <ul className="list-disc pl-5 text-sm text-destructive">
                  {Object.entries(state.fieldErrors)
                    .filter(([key]) => key.startsWith('leadIds'))
                    .map(([key, message]) => (
                      <li key={key}>{message}</li>
                    ))}
                </ul>
              ) : null}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setStep('details')}>
                  Back
                </Button>
                <SubmitButton pending={pending}>Confirm transfer</SubmitButton>
              </DialogFooter>
            </>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
