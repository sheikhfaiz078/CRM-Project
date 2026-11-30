'use client';

import { FilePlus2, LoaderCircle, Wallet } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Field, FormMessage, FormSelect } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { idle, type ActionState } from '@/lib/action-state';
import {
  CREDIT_REASONS,
  DEBIT_REASONS,
  NOTE_REASON_LABELS,
  PAYMENT_METHOD_LABELS,
  type DocumentItem,
} from '@/lib/billing';
import { documentAction, issueNote, recordPayment } from '@/lib/billing-actions';
import { formatMoney, formatQuantity } from '@/lib/format';

function useRun() {
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  return {
    state,
    setState,
    pending,
    run: (work: () => Promise<ActionState>, onDone?: () => void) =>
      startTransition(async () => {
        const result = await work();
        setState(result);
        if (result.ok) onDone?.();
      }),
  };
}

/** Issue a draft tax invoice: the number is taken and the invoice becomes permanent. */
export function IssueInvoiceDialog({ invoiceId, today }: { invoiceId: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [dueDate, setDueDate] = useState('');
  const { state, pending, run } = useRun();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Issue invoice</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Issue this tax invoice?</DialogTitle>
          <DialogDescription>
            It gets the next invoice number for the financial year, GST is recalculated, and the invoice can
            no longer be edited. Corrections are made with credit or debit notes.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Invoice date"
            htmlFor="invoiceDate"
            hint="Not in the future"
            error={state.fieldErrors?.invoiceDate}
          >
            <Input
              id="invoiceDate"
              type="date"
              max={today}
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
          </Field>
          <Field
            label="Due date"
            htmlFor="dueDate"
            hint="Defaults to your payment period"
            error={state.fieldErrors?.dueDate}
          >
            <Input id="dueDate" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
        <FormMessage state={state.ok === false ? state : idle} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Not yet</Button>
          </DialogClose>
          <Button
            disabled={pending}
            onClick={() =>
              run(
                () =>
                  documentAction('invoice', invoiceId, 'issue', {
                    invoiceDate: invoiceDate || undefined,
                    dueDate: dueDate || undefined,
                  }),
                () => setOpen(false),
              )
            }
          >
            {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
            Issue invoice
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Record a payment against an issued tax invoice, or an advance against a proforma invoice. */
export function PaymentDialog({
  target,
  balance,
  today,
}: {
  target: { taxInvoiceId: string } | { proformaInvoiceId: string };
  balance: string;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(balance);
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const { state, setState, pending, run } = useRun();
  const advance = 'proformaInvoiceId' in target;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setAmount(balance);
          setState(idle);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant={advance ? 'outline' : 'default'}>
          <Wallet data-icon="inline-start" />
          {advance ? 'Record advance' : 'Record payment'}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{advance ? 'Record an advance payment' : 'Record a payment'}</DialogTitle>
          <DialogDescription>
            {advance
              ? 'Advances are applied to the tax invoice created from this proforma.'
              : `Balance due ${formatMoney(balance)}. Payments cannot exceed it.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount" htmlFor="amount" required error={state.fieldErrors?.amount}>
            <Input
              id="amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Received on" htmlFor="paidOn" required error={state.fieldErrors?.paidOn}>
            <Input
              id="paidOn"
              type="date"
              max={today}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
          </Field>
          <Field label="Method" htmlFor="method" required>
            <FormSelect
              id="method"
              name="method"
              value={method}
              onValueChange={setMethod}
              options={Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field
            label="Reference"
            htmlFor="reference"
            hint="UTR, cheque or transaction number"
            error={state.fieldErrors?.reference}
          >
            <Input
              id="reference"
              maxLength={100}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          <Field label="Notes" htmlFor="payment-notes" className="sm:col-span-2">
            <Textarea
              id="payment-notes"
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </div>
        <FormMessage state={state.ok === false ? state : idle} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            disabled={pending}
            onClick={() =>
              run(
                () => recordPayment({ ...target, amount, paidOn, method, reference, notes }),
                () => setOpen(false),
              )
            }
          >
            {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
            Record
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface NoteLine {
  invoiceItemId: string;
  selected: boolean;
  taxableValue: string;
  quantity: string;
}

/**
 * Raise a credit note (reduces what the customer owes) or a debit note (increases it) against chosen
 * invoice lines. Tax is calculated by the server at each line's original GST rate.
 */
export function NoteDialog({
  type,
  invoiceId,
  items,
  today,
}: {
  type: 'credit' | 'debit';
  invoiceId: string;
  items: DocumentItem[];
  today: string;
}) {
  const billed = items.filter((item) => item.itemType !== 'optional');
  const [open, setOpen] = useState(false);
  const [noteDate, setNoteDate] = useState(today);
  const [reason, setReason] = useState(type === 'credit' ? 'goods_returned' : 'price_increase');
  const [reasonText, setReasonText] = useState('');
  const [lines, setLines] = useState<NoteLine[]>(
    billed.map((item) => ({ invoiceItemId: item.id, selected: false, taxableValue: '', quantity: '' })),
  );
  const { state, setState, pending, run } = useRun();
  const update = (id: string, change: Partial<NoteLine>) =>
    setLines((current) => current.map((line) => (line.invoiceItemId === id ? { ...line, ...change } : line)));
  const chosen = lines.filter((line) => line.selected);
  const label = type === 'credit' ? 'Credit note' : 'Debit note';
  const errors = state.fieldErrors ?? {};

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setState(idle);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <FilePlus2 data-icon="inline-start" />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New {label.toLowerCase()}</DialogTitle>
          <DialogDescription>
            {type === 'credit'
              ? 'Reduces the taxable value of chosen lines (returns, price reductions, discounts after sale). Must be issued by 30 November after the end of the invoice financial year.'
              : 'Adds taxable value to chosen lines (price increase, extra quantity). GST is charged at the line’s original rate.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date" htmlFor="noteDate" error={errors.noteDate}>
            <Input
              id="noteDate"
              type="date"
              max={today}
              value={noteDate}
              onChange={(e) => setNoteDate(e.target.value)}
            />
          </Field>
          <Field label="Reason" htmlFor="noteReason" required>
            <FormSelect
              id="noteReason"
              name="reason"
              value={reason}
              onValueChange={setReason}
              options={(type === 'credit' ? CREDIT_REASONS : DEBIT_REASONS).map((value) => ({
                value,
                label: NOTE_REASON_LABELS[value],
              }))}
            />
          </Field>
          <Field
            label="Explanation"
            htmlFor="reasonText"
            className="sm:col-span-2"
            hint="Printed on the note"
          >
            <Input
              id="reasonText"
              maxLength={1000}
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
            />
          </Field>
        </div>
        <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
          {billed.map((item, index) => {
            const line = lines[index];
            const position = chosen.findIndex((c) => c.invoiceItemId === item.id);
            return (
              <div
                key={item.id}
                className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_8rem_7rem] sm:items-end"
              >
                <label htmlFor={`note-${item.id}-pick`} className="flex items-start gap-2 text-sm">
                  <Checkbox
                    id={`note-${item.id}-pick`}
                    aria-label={`Adjust ${item.description}`}
                    className="mt-0.5"
                    checked={line.selected}
                    onCheckedChange={(checked) => update(item.id, { selected: checked === true })}
                  />
                  <span>
                    <span className="font-medium">{item.description}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatQuantity(item.quantity)} {item.unit} · taxable {formatMoney(item.taxableValue)} ·
                      GST {formatQuantity(item.gstRate)}%
                    </span>
                  </span>
                </label>
                <Field
                  label="Taxable amount"
                  htmlFor={`note-${item.id}-value`}
                  error={position >= 0 ? errors[`items.${position}.taxableValue`] : undefined}
                >
                  <Input
                    id={`note-${item.id}-value`}
                    inputMode="decimal"
                    disabled={!line.selected}
                    value={line.taxableValue}
                    onChange={(e) => update(item.id, { taxableValue: e.target.value })}
                  />
                </Field>
                <Field
                  label="Quantity"
                  htmlFor={`note-${item.id}-qty`}
                  hint="If goods move"
                  error={position >= 0 ? errors[`items.${position}.quantity`] : undefined}
                >
                  <Input
                    id={`note-${item.id}-qty`}
                    inputMode="decimal"
                    disabled={!line.selected}
                    value={line.quantity}
                    onChange={(e) => update(item.id, { quantity: e.target.value })}
                  />
                </Field>
              </div>
            );
          })}
        </div>
        <FormMessage state={state.ok === false ? state : idle} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            disabled={pending || chosen.length === 0}
            onClick={() =>
              run(
                () =>
                  issueNote(type, {
                    taxInvoiceId: invoiceId,
                    noteDate,
                    reason,
                    reasonText,
                    items: chosen.map(({ invoiceItemId, taxableValue, quantity }) => ({
                      invoiceItemId,
                      taxableValue,
                      quantity,
                    })),
                  }),
                () => setOpen(false),
              )
            }
          >
            {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
            Issue {label.toLowerCase()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
