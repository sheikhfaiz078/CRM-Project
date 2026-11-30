import type { Metadata } from 'next';
import { Info, Pencil } from 'lucide-react';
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
import { PaymentDialog } from '@/components/billing/invoice-actions';
import { PageHeader } from '@/components/crm/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { PROFORMA_STATUS_LABELS, type ProformaDetail } from '@/lib/billing';
import { createFrom, deleteDraft, documentAction, documentActionWithReason } from '@/lib/billing-actions';
import { loadCustomer } from '@/lib/billing-data';
import { formatDate, formatMoney, formatPhone, todayIn } from '@/lib/format';
import { addAmounts, isPositive, subtractAmount } from '@/lib/money';
import { can, getSession } from '@/lib/session-data';

export const metadata: Metadata = { title: 'Proforma invoice' };

export default function ProformaPage({ params }: PageProps<'/proforma-invoices/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
      <Proforma params={params} />
    </Suspense>
  );
}

async function Proforma({ params }: { params: PageProps<'/proforma-invoices/[id]'>['params'] }) {
  const { id } = await params;
  let p: ProformaDetail;
  try {
    p = await api<ProformaDetail>(`/proforma-invoices/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const [session, customer] = await Promise.all([getSession(), loadCustomer(p.customerId)]);
  const timeZone = session.organization.timezone;
  const manage = can(session, 'proforma.manage');
  const received = addAmounts('0', ...p.payments.map((payment) => payment.amount));
  const balance = subtractAmount(p.grandTotal, received);
  const sendable = p.status === 'issued' || p.status === 'converted';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: '/proforma-invoices', label: 'Proforma invoices' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {p.proformaNumber ?? 'Draft proforma invoice'}
            <StatusBadge status={p.status} label={PROFORMA_STATUS_LABELS[p.status]} />
          </span>
        }
        description={`${customer?.companyName ?? p.customer.name} · ${formatMoney(p.grandTotal)}`}
        actions={
          <>
            <PdfMenu type="proforma" id={p.id} />
            {sendable && can(session, 'email.send') ? (
              <EmailDialog
                documentType="proforma_invoice"
                documentId={p.id}
                defaultTo={customer?.email ?? null}
              />
            ) : null}
            {sendable && can(session, 'whatsapp.send') ? (
              <WhatsappDialog
                documentType="proforma_invoice"
                documentId={p.id}
                defaultPhone={formatPhone(customer?.mobileE164) || null}
              />
            ) : null}
            {manage && p.status === 'draft' ? (
              <Button asChild variant="outline">
                <Link href={`/proforma-invoices/${p.id}/edit`}>
                  <Pencil data-icon="inline-start" />
                  Edit
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Alert>
        <Info />
        <AlertTitle>This is not a tax invoice</AlertTitle>
        <AlertDescription>
          A proforma invoice asks for payment in advance and has its own number series. Issue a GST tax
          invoice on supply; advances recorded here are applied to it automatically.
        </AlertDescription>
      </Alert>

      {manage || can(session, 'payment.record') || can(session, 'invoice.manage') ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-sm text-muted-foreground">Next step</span>
            {manage && p.status === 'draft' ? (
              <>
                <ActionButton
                  variant="default"
                  run={documentAction.bind(null, 'proforma', p.id, 'issue', undefined)}
                  confirm={{
                    title: 'Issue this proforma invoice?',
                    description:
                      'It gets the next proforma number and can be sent to the customer. Drafts are watermarked.',
                    action: 'Issue proforma',
                  }}
                >
                  Issue proforma
                </ActionButton>
                <ActionButton
                  variant="ghost"
                  run={deleteDraft.bind(null, 'proforma', p.id)}
                  confirm={{
                    title: 'Delete this draft?',
                    description: 'The draft is removed.',
                    action: 'Delete draft',
                  }}
                >
                  Delete draft
                </ActionButton>
              </>
            ) : null}
            {p.status === 'issued' && can(session, 'payment.record') && isPositive(balance) ? (
              <PaymentDialog
                target={{ proformaInvoiceId: p.id }}
                balance={balance}
                today={todayIn(timeZone)}
              />
            ) : null}
            {p.status === 'issued' && can(session, 'invoice.manage') ? (
              <ActionButton
                variant="default"
                run={createFrom.bind(null, 'proforma', p.id, 'convert-to-invoice')}
              >
                Create tax invoice
              </ActionButton>
            ) : null}
            {manage && p.status === 'issued' ? (
              <ReasonButton
                label="Cancel"
                variant="ghost"
                title="Cancel this proforma invoice?"
                description="The number stays used. Void any advances recorded against it first."
                confirmLabel="Cancel proforma"
                run={documentActionWithReason.bind(null, 'proforma', p.id, 'cancel')}
              />
            ) : null}
            {p.status === 'converted' ? (
              <span className="text-sm text-muted-foreground">
                A tax invoice has been issued for this proforma.
              </span>
            ) : null}
            {p.status === 'cancelled' ? (
              <span className="text-sm text-muted-foreground">Cancelled: {p.cancelReason}</span>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <DocumentLines
          items={p.items}
          totals={p}
          supplyType={p.supplyType}
          placeOfSupplyState={p.placeOfSupplyState}
          extraTotals={
            p.payments.length ? (
              <>
                <dt className="text-muted-foreground">Advance received</dt>
                <dd className="text-right">{formatMoney(received)}</dd>
                <dt className="font-medium">Balance</dt>
                <dd className="text-right font-medium">{formatMoney(balance)}</dd>
              </>
            ) : null
          }
        />
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3">
                <Detail label="Customer">{customer?.companyName ?? customer?.name ?? p.customer.name}</Detail>
                <Detail label="Date">{formatDate(p.proformaDate, timeZone)}</Detail>
                {p.validUntil ? (
                  <Detail label="Valid until">{formatDate(p.validUntil, timeZone)}</Detail>
                ) : null}
                {p.quotation ? (
                  <Detail label="Quotation">
                    <Link href={`/quotations/${p.quotation.id}`} className="text-primary hover:underline">
                      {p.quotation.quotationNumber}
                    </Link>
                  </Detail>
                ) : null}
              </dl>
            </CardContent>
          </Card>
          {p.payments.length ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Advances</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-2 text-sm">
                  {p.payments.map((payment) => (
                    <li key={payment.id} className="flex justify-between gap-2">
                      <span>
                        {payment.receiptNumber}
                        <span className="block text-xs text-muted-foreground">
                          {formatDate(payment.paidOn, timeZone)}
                        </span>
                      </span>
                      <span className="tabular-nums">{formatMoney(payment.amount)}</span>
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
