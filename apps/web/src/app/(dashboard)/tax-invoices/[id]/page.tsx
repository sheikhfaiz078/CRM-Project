import type { Metadata } from 'next';
import { Lock, Pencil } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import {
  ActionButton,
  EmailDialog,
  PdfMenu,
  ReasonButton,
  WhatsappDialog,
} from '@/components/billing/document-actions';
import { Detail, DocumentLines, StatusBadge } from '@/components/billing/document-view';
import { IssueInvoiceDialog, NoteDialog, PaymentDialog } from '@/components/billing/invoice-actions';
import { ReminderDialog } from '@/components/billing/reminder-dialog';
import { PageHeader } from '@/components/crm/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import {
  INVOICE_STATUS_LABELS,
  NOTE_REASON_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type TaxInvoiceDetail,
} from '@/lib/billing';
import { cancelNote, deleteDraft, documentActionWithReason, voidPayment } from '@/lib/billing-actions';
import { loadCustomer } from '@/lib/billing-data';
import { formatDate, formatDateTime, formatMoney, formatPhone, todayIn } from '@/lib/format';
import {
  deliveryTone,
  EMAIL_STATUS_LABELS,
  MESSAGE_STATUS_LABELS,
  type PaymentReminder,
} from '@/lib/messaging';
import { isPositive, isZero } from '@/lib/money';
import { can, getSession } from '@/lib/session-data';

export const metadata: Metadata = { title: 'Tax invoice' };

export default function TaxInvoicePage({ params }: PageProps<'/tax-invoices/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
      <TaxInvoice params={params} />
    </Suspense>
  );
}

async function TaxInvoice({ params }: { params: PageProps<'/tax-invoices/[id]'>['params'] }) {
  const { id } = await params;
  let inv: TaxInvoiceDetail;
  try {
    inv = await api<TaxInvoiceDetail>(`/tax-invoices/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const [session, customer] = await Promise.all([getSession(), loadCustomer(inv.customerId)]);
  const timeZone = session.organization.timezone;
  const today = todayIn(timeZone);
  const issued = inv.status === 'issued';
  const notes = inv.gstNotes;
  const canRemind =
    issued && isPositive(inv.balanceDue) && (can(session, 'email.send') || can(session, 'whatsapp.send'));
  const reminders = issued ? await api<PaymentReminder[]>(`/tax-invoices/${inv.id}/reminders`) : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: '/tax-invoices', label: 'Tax invoices' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {inv.invoiceNumber ?? 'Draft tax invoice'}
            <StatusBadge status={inv.status} label={INVOICE_STATUS_LABELS[inv.status]} />
            {issued ? (
              <StatusBadge status={inv.paymentStatus} label={PAYMENT_STATUS_LABELS[inv.paymentStatus]} />
            ) : null}
            {inv.isOverdue ? <StatusBadge status="rejected" label="Overdue" /> : null}
          </span>
        }
        description={`${customer?.companyName ?? inv.customer.name} · ${formatMoney(inv.grandTotal)}${issued ? ` · balance ${formatMoney(inv.balanceDue)}` : ''}`}
        actions={
          <>
            <PdfMenu type="invoice" id={inv.id} invoice />
            {issued && can(session, 'email.send') ? (
              <EmailDialog
                documentType="tax_invoice"
                documentId={inv.id}
                defaultTo={customer?.email ?? null}
              />
            ) : null}
            {issued && can(session, 'whatsapp.send') ? (
              <WhatsappDialog
                documentType="tax_invoice"
                documentId={inv.id}
                defaultPhone={formatPhone(customer?.mobileE164) || null}
              />
            ) : null}
            {inv.status === 'draft' && can(session, 'invoice.manage') ? (
              <Button asChild variant="outline">
                <Link href={`/tax-invoices/${inv.id}/edit`}>
                  <Pencil data-icon="inline-start" />
                  Edit
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-2">
          {inv.status === 'draft' ? (
            <>
              <span className="mr-2 text-sm text-muted-foreground">
                Draft: no number yet, not valid for GST.
              </span>
              {can(session, 'invoice.issue') ? <IssueInvoiceDialog invoiceId={inv.id} today={today} /> : null}
              {can(session, 'invoice.manage') ? (
                <ActionButton
                  variant="ghost"
                  run={deleteDraft.bind(null, 'invoice', inv.id)}
                  confirm={{
                    title: 'Delete this draft?',
                    description: 'Only drafts can be deleted; no number is used.',
                    action: 'Delete draft',
                  }}
                >
                  Delete draft
                </ActionButton>
              ) : null}
            </>
          ) : null}
          {issued ? (
            <>
              <span className="mr-2 flex items-center gap-1 text-sm text-muted-foreground">
                <Lock className="size-4" aria-hidden />
                Issued {inv.issuedAt ? formatDateTime(inv.issuedAt, timeZone) : ''}; locked against changes.
              </span>
              {can(session, 'payment.record') && isPositive(inv.balanceDue) ? (
                <PaymentDialog target={{ taxInvoiceId: inv.id }} balance={inv.balanceDue} today={today} />
              ) : null}
              {canRemind ? (
                <ReminderDialog
                  invoiceId={inv.id}
                  balance={formatMoney(inv.balanceDue)}
                  defaultEmail={customer?.email ?? null}
                  defaultPhone={formatPhone(customer?.mobileE164) || null}
                  canEmail={can(session, 'email.send')}
                  canWhatsapp={can(session, 'whatsapp.send')}
                />
              ) : null}
              {can(session, 'invoice.issue') ? (
                <>
                  <NoteDialog type="credit" invoiceId={inv.id} items={inv.items} today={today} />
                  <NoteDialog type="debit" invoiceId={inv.id} items={inv.items} today={today} />
                </>
              ) : null}
              {can(session, 'invoice.cancel') ? (
                <ReasonButton
                  label="Cancel invoice"
                  variant="ghost"
                  title="Cancel this tax invoice?"
                  description="The number stays used and the invoice is kept as cancelled. Void payments and cancel notes first. To correct an amount, raise a credit or debit note instead."
                  confirmLabel="Cancel invoice"
                  run={documentActionWithReason.bind(null, 'invoice', inv.id, 'cancel')}
                />
              ) : null}
            </>
          ) : null}
          {inv.status === 'cancelled' ? (
            <span className="text-sm text-muted-foreground">
              Cancelled {inv.cancelledAt ? formatDateTime(inv.cancelledAt, timeZone) : ''}: {inv.cancelReason}
            </span>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <DocumentLines
            items={inv.items}
            totals={inv}
            supplyType={inv.supplyType}
            placeOfSupplyState={inv.placeOfSupplyState}
            extraTotals={
              issued ? (
                <>
                  {!isZero(inv.debitTotal) ? (
                    <>
                      <dt className="text-muted-foreground">Debit notes</dt>
                      <dd className="text-right">{formatMoney(inv.debitTotal)}</dd>
                    </>
                  ) : null}
                  {!isZero(inv.creditTotal) ? (
                    <>
                      <dt className="text-muted-foreground">Credit notes</dt>
                      <dd className="text-right">-{formatMoney(inv.creditTotal)}</dd>
                    </>
                  ) : null}
                  <dt className="text-muted-foreground">Paid</dt>
                  <dd className="text-right">{formatMoney(inv.amountPaid)}</dd>
                  <dt className="font-medium">Balance due</dt>
                  <dd className="text-right font-medium">{formatMoney(inv.balanceDue)}</dd>
                </>
              ) : null
            }
          />
          {inv.amountInWords ? (
            <p className="text-sm text-muted-foreground italic">{inv.amountInWords}</p>
          ) : null}

          {notes.length ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Credit and debit notes</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {notes.map((note) => (
                    <li key={note.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <a
                          href={`/pdf/${note.noteType}-note/${note.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-primary hover:underline"
                        >
                          {note.noteNumber}
                        </a>
                        <span className="ml-2 text-muted-foreground">
                          {note.noteType === 'credit' ? 'Credit' : 'Debit'} ·{' '}
                          {NOTE_REASON_LABELS[note.reason]} · {formatDate(note.noteDate, timeZone)}
                        </span>
                      </div>
                      <StatusBadge
                        status={note.status}
                        label={note.status === 'issued' ? 'Issued' : 'Cancelled'}
                      />
                      <span className="w-28 text-right tabular-nums">
                        {note.noteType === 'credit' ? '-' : ''}
                        {formatMoney(note.grandTotal)}
                      </span>
                      {note.status === 'issued' && can(session, 'email.send') ? (
                        <EmailDialog
                          documentType={note.noteType === 'credit' ? 'credit_note' : 'debit_note'}
                          documentId={note.id}
                          defaultTo={customer?.email ?? null}
                        />
                      ) : null}
                      {note.status === 'issued' && can(session, 'invoice.cancel') ? (
                        <ReasonButton
                          label="Cancel"
                          variant="ghost"
                          title={`Cancel ${note.noteNumber}?`}
                          description="Its number stays used and its effect on the invoice balance is reversed."
                          confirmLabel="Cancel note"
                          run={cancelNote.bind(null, note.noteType, note.id)}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3">
                <Detail label="Customer">
                  {customer?.companyName ?? customer?.name ?? inv.customer.name}
                  <span className="block text-muted-foreground">
                    {(inv.customerGstin ?? customer?.gstin)
                      ? `GSTIN ${inv.customerGstin ?? customer?.gstin}`
                      : 'Unregistered (B2C)'}
                  </span>
                </Detail>
                {inv.invoiceDate ? (
                  <Detail label="Invoice date">{formatDate(inv.invoiceDate, timeZone)}</Detail>
                ) : null}
                {inv.dueDate ? <Detail label="Due date">{formatDate(inv.dueDate, timeZone)}</Detail> : null}
                {inv.financialYear ? <Detail label="Financial year">{inv.financialYear}</Detail> : null}
                {inv.quotation ? (
                  <Detail label="Quotation">
                    <Link href={`/quotations/${inv.quotation.id}`} className="text-primary hover:underline">
                      {inv.quotation.quotationNumber}
                    </Link>
                  </Detail>
                ) : null}
                {inv.proformaInvoice ? (
                  <Detail label="Proforma">
                    <Link
                      href={`/proforma-invoices/${inv.proformaInvoice.id}`}
                      className="text-primary hover:underline"
                    >
                      {inv.proformaInvoice.proformaNumber ?? 'Draft'}
                    </Link>
                  </Detail>
                ) : null}
              </dl>
            </CardContent>
          </Card>
          {reminders.length ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Payment reminders</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-3 text-sm">
                  {reminders.map((reminder) => {
                    const status = reminder.emailLog?.status ?? reminder.whatsappMessage?.status ?? 'sent';
                    const label =
                      reminder.channel === 'email'
                        ? EMAIL_STATUS_LABELS[reminder.emailLog?.status ?? 'sent']
                        : MESSAGE_STATUS_LABELS[reminder.whatsappMessage?.status ?? 'sent'];
                    const problem =
                      reminder.emailLog?.error ??
                      (['bounced', 'complained', 'delayed'].includes(status)
                        ? reminder.emailLog?.statusDetail
                        : null) ??
                      (status === 'failed' ? reminder.whatsappMessage?.errorMessage : null);
                    return (
                      <li key={reminder.id} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span>{reminder.channel === 'email' ? 'E-mail' : 'WhatsApp'}</span>
                          <Badge variant={deliveryTone(status)}>{label}</Badge>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {formatDateTime(reminder.createdAt, timeZone)}
                          {reminder.sentBy ? ` · ${reminder.sentBy.name}` : ''} · balance{' '}
                          {formatMoney(reminder.balanceDue)}
                        </span>
                        {problem ? <span className="text-xs text-destructive">{problem}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          ) : null}
          {inv.payments.length ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Payments</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-3 text-sm">
                  {inv.payments.map((payment) => (
                    <li key={payment.id} className="flex flex-col gap-1">
                      <div className="flex justify-between gap-2">
                        <span
                          className={
                            payment.status === 'void' ? 'text-muted-foreground line-through' : undefined
                          }
                        >
                          {payment.receiptNumber}
                        </span>
                        <span className="tabular-nums">{formatMoney(payment.amount)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>
                          {formatDate(payment.paidOn, timeZone)} ·{' '}
                          {PAYMENT_METHOD_LABELS[payment.method] ?? payment.method}
                          {payment.status === 'void' ? ' · void' : ''}
                        </span>
                        {payment.status === 'received' && can(session, 'payment.void') ? (
                          <ReasonButton
                            label="Void"
                            variant="ghost"
                            title={`Void ${payment.receiptNumber}?`}
                            description="Use for bounced cheques or wrong entries. The invoice balance is restored."
                            confirmLabel="Void payment"
                            run={voidPayment.bind(null, payment.id)}
                          />
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
