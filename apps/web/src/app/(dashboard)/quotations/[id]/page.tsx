import type { Metadata } from 'next';
import { Pencil } from 'lucide-react';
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
import { PageHeader } from '@/components/crm/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import {
  PROFORMA_STATUS_LABELS,
  QUOTATION_STATUS_LABELS,
  type ProformaDetail,
  type QuotationDetail,
} from '@/lib/billing';
import { createFrom, deleteDraft, documentAction, documentActionWithReason } from '@/lib/billing-actions';
import { loadCustomer } from '@/lib/billing-data';
import { formatDate, formatDateTime, formatMoney, formatPhone } from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type { Page } from '@/lib/types';

export const metadata: Metadata = { title: 'Quotation' };

export default function QuotationPage({ params }: PageProps<'/quotations/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
      <Quotation params={params} />
    </Suspense>
  );
}

async function Quotation({ params }: { params: PageProps<'/quotations/[id]'>['params'] }) {
  const { id } = await params;
  let q: QuotationDetail;
  try {
    q = await api<QuotationDetail>(`/quotations/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const session = await getSession();
  const [customer, proformas] = await Promise.all([
    loadCustomer(q.customerId),
    can(session, 'proforma.read')
      ? api<Page<ProformaDetail>>('/proforma-invoices', { query: { quotationId: id, pageSize: 20 } })
      : Promise.resolve(null),
  ]);
  const timeZone = session.organization.timezone;
  const manage = can(session, 'quotation.manage');
  const number = `${q.quotationNumber}${q.revision ? ` R${q.revision}` : ''}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: '/quotations', label: 'Quotations' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {number}
            <StatusBadge status={q.status} label={QUOTATION_STATUS_LABELS[q.status]} />
          </span>
        }
        description={`${customer?.companyName ?? q.customer.name} · ${formatMoney(q.grandTotal)} including GST`}
        actions={
          <>
            <PdfMenu type="quotation" id={q.id} />
            {manage && ['draft', 'sent', 'accepted'].includes(q.status) && can(session, 'email.send') ? (
              <EmailDialog documentType="quotation" documentId={q.id} defaultTo={customer?.email ?? null} />
            ) : null}
            {manage && ['draft', 'sent', 'accepted'].includes(q.status) && can(session, 'whatsapp.send') ? (
              <WhatsappDialog
                documentType="quotation"
                documentId={q.id}
                defaultPhone={formatPhone(customer?.mobileE164) || null}
              />
            ) : null}
            {manage && q.status === 'draft' ? (
              <Button asChild variant="outline">
                <Link href={`/quotations/${q.id}/edit`}>
                  <Pencil data-icon="inline-start" />
                  Edit
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {manage ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-sm text-muted-foreground">Next step</span>
            {q.status === 'draft' ? (
              <>
                <ActionButton
                  variant="default"
                  run={documentAction.bind(null, 'quotation', q.id, 'send', undefined)}
                >
                  Mark as sent
                </ActionButton>
                <ActionButton
                  variant="ghost"
                  run={deleteDraft.bind(null, 'quotation', q.id)}
                  confirm={{
                    title: 'Delete this draft?',
                    description: 'The draft quotation is removed. Sent quotations cannot be deleted.',
                    action: 'Delete draft',
                  }}
                >
                  Delete draft
                </ActionButton>
              </>
            ) : null}
            {q.status === 'sent' ? (
              <>
                <ActionButton
                  variant="default"
                  run={documentAction.bind(null, 'quotation', q.id, 'accept', undefined)}
                >
                  Customer accepted
                </ActionButton>
                <ReasonButton
                  label="Customer rejected"
                  title="Record the rejection"
                  description="The reason helps you revise the offer and shows in reports."
                  minLength={3}
                  confirmLabel="Mark rejected"
                  run={documentActionWithReason.bind(null, 'quotation', q.id, 'reject')}
                />
                <ActionButton run={documentAction.bind(null, 'quotation', q.id, 'expire', undefined)}>
                  Mark expired
                </ActionButton>
              </>
            ) : null}
            {['sent', 'rejected', 'expired'].includes(q.status) ? (
              <ActionButton
                run={createFrom.bind(null, 'quotation', q.id, 'revise')}
                confirm={{
                  title: 'Create a revision?',
                  description:
                    'A new draft with the same number and the next revision is created; this one is marked revised.',
                  action: 'Create revision',
                }}
              >
                Revise
              </ActionButton>
            ) : null}
            {['sent', 'accepted'].includes(q.status) && can(session, 'proforma.manage') ? (
              <ActionButton
                variant={q.status === 'accepted' ? 'default' : 'outline'}
                run={createFrom.bind(null, 'quotation', q.id, 'convert-to-proforma')}
              >
                Create proforma invoice
              </ActionButton>
            ) : null}
            {q.status === 'accepted' && can(session, 'invoice.manage') ? (
              <ActionButton run={createFrom.bind(null, 'quotation', q.id, 'convert-to-invoice')}>
                Create tax invoice
              </ActionButton>
            ) : null}
            {q.status === 'revised' ? (
              <span className="text-sm text-muted-foreground">
                Replaced by a newer revision; nothing more to do here.
              </span>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <DocumentLines
          items={q.items}
          totals={q}
          supplyType={q.supplyType}
          placeOfSupplyState={q.placeOfSupplyState}
        />
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3">
                <Detail label="Customer">
                  {customer ? (
                    <span>
                      {customer.companyName ?? customer.name}
                      <span className="block text-muted-foreground">
                        {customer.gstin ? `GSTIN ${customer.gstin}` : 'Unregistered'}
                      </span>
                    </span>
                  ) : (
                    q.customer.name
                  )}
                </Detail>
                <Detail label="Quotation date">{formatDate(q.quotationDate, timeZone)}</Detail>
                <Detail label="Valid until">{formatDate(q.validUntil, timeZone)}</Detail>
                <Detail label="Owner">{q.owner?.name ?? 'Nobody'}</Detail>
                {q.lead ? (
                  <Detail label="Lead">
                    <Link href={`/leads/${q.lead.id}`} className="text-primary hover:underline">
                      {q.lead.leadNumber} {q.lead.contactName}
                    </Link>
                  </Detail>
                ) : null}
                {q.sentAt ? <Detail label="Sent">{formatDateTime(q.sentAt, timeZone)}</Detail> : null}
                {q.decidedAt ? (
                  <Detail label={q.status === 'accepted' ? 'Accepted' : 'Closed'}>
                    {formatDateTime(q.decidedAt, timeZone)}
                  </Detail>
                ) : null}
                {q.rejectionReason ? <Detail label="Rejection reason">{q.rejectionReason}</Detail> : null}
                {q.paymentTerms ? <Detail label="Payment terms">{q.paymentTerms}</Detail> : null}
              </dl>
            </CardContent>
          </Card>
          {proformas && proformas.data.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Proforma invoices</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-2 text-sm">
                  {proformas.data.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2">
                      <Link href={`/proforma-invoices/${p.id}`} className="text-primary hover:underline">
                        {p.proformaNumber ?? 'Draft'}
                      </Link>
                      <StatusBadge status={p.status} label={PROFORMA_STATUS_LABELS[p.status]} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
          {q.terms || q.notes ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Terms and notes</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm whitespace-pre-line">
                {q.terms ? <p>{q.terms}</p> : null}
                {q.notes ? <p className="text-muted-foreground">{q.notes}</p> : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
