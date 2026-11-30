import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Detail } from '@/components/billing/document-view';
import { PageHeader } from '@/components/crm/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import {
  deliveryTone,
  EMAIL_STATUS_LABELS,
  EMAIL_TEMPLATE_LABELS,
  type EmailLogEntry,
} from '@/lib/messaging';
import { getSession } from '@/lib/session-data';

export const metadata: Metadata = { title: 'E-mail' };

const EVENT_LABELS: Record<string, string> = {
  send: 'Accepted by Amazon SES',
  delivery: 'Delivered to the receiving server',
  delivery_delay: 'Delivery delayed',
  bounce: 'Bounced',
  complaint: 'Marked as spam',
  reject: 'Rejected by SES',
  rendering_failure: 'Could not be rendered',
  open: 'Opened',
  click: 'Link clicked',
};

const DOCUMENT_PATHS: Record<string, string> = {
  quotation: '/quotations',
  proforma_invoice: '/proforma-invoices',
  tax_invoice: '/tax-invoices',
  lead: '/leads',
};

export default function EmailPage({ params }: PageProps<'/emails/[id]'>) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <Email params={params} />
    </Suspense>
  );
}

async function Email({ params }: { params: PageProps<'/emails/[id]'>['params'] }) {
  const { id } = await params;
  let email: EmailLogEntry;
  try {
    email = await api<EmailLogEntry>(`/emails/${id}`);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) notFound();
    throw error;
  }
  const session = await getSession();
  const timeZone = session.organization.timezone;
  const related = email.entityType && email.entityId ? DOCUMENT_PATHS[email.entityType] : undefined;
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader
        back={{ href: '/emails', label: 'E-mail log' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {email.subject}
            <Badge variant={deliveryTone(email.status)}>{EMAIL_STATUS_LABELS[email.status]}</Badge>
          </span>
        }
        description={`${EMAIL_TEMPLATE_LABELS[email.template] ?? email.template} · ${formatDateTime(email.createdAt, timeZone)}${email.sentBy ? ` by ${email.sentBy.name}` : ''}`}
      />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3">
              <Detail label="To">{email.toAddresses.join(', ')}</Detail>
              {email.ccAddresses.length ? <Detail label="Cc">{email.ccAddresses.join(', ')}</Detail> : null}
              {email.error ? <Detail label="Error">{email.error}</Detail> : null}
              {email.statusDetail ? <Detail label="Latest report">{email.statusDetail}</Detail> : null}
              {email.providerMessageId ? (
                <Detail label="SES message id">{email.providerMessageId}</Detail>
              ) : null}
              {related ? (
                <Detail label="About">
                  <a href={`${related}/${email.entityId}`} className="text-primary hover:underline">
                    Open the {EMAIL_TEMPLATE_LABELS[email.entityType ?? '']?.toLowerCase() ?? 'record'}
                  </a>
                </Detail>
              ) : null}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Delivery events</CardTitle>
          </CardHeader>
          <CardContent>
            {email.events?.length ? (
              <ol className="flex flex-col gap-3 text-sm">
                {email.events.map((event) => (
                  <li key={event.id} className="flex flex-col">
                    <span className="font-medium">{EVENT_LABELS[event.eventType] ?? event.eventType}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(event.occurredAt, timeZone)}
                      {event.recipients.length ? ` · ${event.recipients.join(', ')}` : ''}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">
                {email.status === 'failed'
                  ? 'Amazon SES did not accept this e-mail.'
                  : 'No delivery events yet. They arrive once SES delivery events are set up (see Settings, Messaging).'}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
