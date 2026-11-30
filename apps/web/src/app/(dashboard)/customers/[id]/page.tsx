import {
  CalendarClock,
  Contact,
  FileClock,
  FileText,
  History,
  Inbox,
  LayoutList,
  MapPin,
  MessageCircle,
  Pencil,
  Receipt,
  StickyNote,
  Wallet,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { StatusBadge } from '@/components/billing/document-view';
import { LeadStatusBadge } from '@/components/crm/badges';
import { PageHeader } from '@/components/crm/page-header';
import {
  AddressDialog,
  ContactDialog,
  RemoveDialog,
  StatusDialog,
} from '@/components/customers/customer-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import {
  INVOICE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  PROFORMA_STATUS_LABELS,
  QUOTATION_STATUS_LABELS,
} from '@/lib/billing';
import {
  CHANNEL_LABELS,
  CUSTOMER_TYPE_LABELS,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPhone,
  SOURCE_LABELS,
  stateName,
} from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type {
  Customer,
  FollowUp,
  Lead,
  LeadTransfer,
  Page,
  TimelineEvent,
  WhatsappConversation,
} from '@/lib/types';
import { removeAddress, removeContact, saveAddress, saveContact, setCustomerActive } from '../actions';

export const metadata: Metadata = { title: 'Customer' };

interface QuotationRow {
  id: string;
  quotationNumber: string;
  revision: number;
  status: keyof typeof QUOTATION_STATUS_LABELS;
  quotationDate: string;
  grandTotal: string;
}
interface ProformaRow {
  id: string;
  proformaNumber: string | null;
  status: keyof typeof PROFORMA_STATUS_LABELS;
  proformaDate: string | null;
  grandTotal: string;
}
interface InvoiceRow {
  id: string;
  invoiceNumber: string | null;
  status: keyof typeof INVOICE_STATUS_LABELS;
  paymentStatus: keyof typeof PAYMENT_STATUS_LABELS;
  invoiceDate: string | null;
  grandTotal: string;
  amountPaid: string;
}
interface PaymentRow {
  id: string;
  receiptNumber: string;
  paidOn: string;
  amount: string;
  method: string;
  status: 'received' | 'void';
}

async function optional<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

export default function CustomerPage({ params }: PageProps<'/customers/[id]'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <CustomerProfile params={params} />
      </Suspense>
    </div>
  );
}

async function CustomerProfile({ params }: { params: PageProps<'/customers/[id]'>['params'] }) {
  const [{ id }, session] = await Promise.all([params, getSession()]);
  const customer = await optional(api<Customer>(`/customers/${id}`));
  if (!customer) notFound();
  const tz = session.organization.timezone;
  const page = { customerId: id, pageSize: 50 };
  const [timeline, leads, quotations, proformas, invoices, payments, conversations, followUps] =
    await Promise.all([
      api<TimelineEvent[]>(`/customers/${id}/timeline`),
      can(session, 'lead.read') ? optional(api<Page<Lead>>('/leads', { query: page })) : null,
      can(session, 'quotation.read')
        ? optional(api<Page<QuotationRow>>('/quotations', { query: page }))
        : null,
      can(session, 'proforma.read')
        ? optional(api<Page<ProformaRow>>('/proforma-invoices', { query: page }))
        : null,
      can(session, 'invoice.read') ? optional(api<Page<InvoiceRow>>('/tax-invoices', { query: page })) : null,
      can(session, 'payment.read') ? optional(api<Page<PaymentRow>>('/payments', { query: page })) : null,
      can(session, 'whatsapp.read')
        ? optional(
            api<Page<WhatsappConversation>>('/whatsapp/conversations', {
              query: { customerId: id, pageSize: 20 },
            }),
          )
        : null,
      can(session, 'follow_up.read')
        ? optional(api<Page<FollowUp>>('/follow-ups', { query: { ...page, sort: '-dueAt' } }))
        : null,
    ]);
  const transfers = leads
    ? (
        await Promise.all(
          leads.data.slice(0, 10).map((lead) => optional(api<LeadTransfer[]>(`/leads/${lead.id}/transfers`))),
        )
      ).flatMap((list, index) =>
        (list ?? []).map((t) => ({ ...t, leadNumber: leads.data[index].leadNumber })),
      )
    : [];
  const canEdit = can(session, 'customer.update');
  const outstanding = invoices
    ? invoices.data
        .filter((invoice) => invoice.status === 'issued')
        .reduce(
          (sum, invoice) =>
            sum + Math.round(Number(invoice.grandTotal) * 100) - Math.round(Number(invoice.amountPaid) * 100),
          0,
        )
    : null;

  return (
    <>
      <PageHeader
        kicker={customer.customerNumber}
        title={customer.name}
        back={{ href: '/customers', label: 'Customers' }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {customer.companyName ? <span>{customer.companyName}</span> : null}
            <Badge variant="outline">
              {CUSTOMER_TYPE_LABELS[customer.customerType] ?? customer.customerType}
            </Badge>
            {customer.isActive ? (
              <Badge variant="outline">Active</Badge>
            ) : (
              <Badge variant="secondary">Inactive</Badge>
            )}
          </span>
        }
        actions={
          canEdit ? (
            <>
              <Button asChild variant="outline">
                <Link href={`/customers/${id}/edit`}>
                  <Pencil data-icon="inline-start" />
                  Edit
                </Link>
              </Button>
              <StatusDialog
                action={setCustomerActive.bind(null, id, !customer.isActive)}
                active={customer.isActive ?? true}
                name={customer.name}
              />
            </>
          ) : null
        }
      />

      <Tabs defaultValue="overview" className="flex flex-col gap-4">
        <div className="overflow-x-auto">
          <TabsList className="w-max">
            <Tab value="overview" icon={<LayoutList />} label="Overview" />
            <Tab value="contacts" icon={<Contact />} label="Contacts" count={customer.contacts?.length} />
            {leads ? (
              <Tab value="enquiries" icon={<Inbox />} label="Enquiries" count={leads.meta.total} />
            ) : null}
            {leads ? (
              <Tab value="lead-history" icon={<History />} label="Lead history" count={transfers.length} />
            ) : null}
            {quotations ? (
              <Tab value="quotations" icon={<FileText />} label="Quotations" count={quotations.meta.total} />
            ) : null}
            {proformas ? (
              <Tab
                value="proformas"
                icon={<FileClock />}
                label="Proforma invoices"
                count={proformas.meta.total}
              />
            ) : null}
            {invoices ? (
              <Tab value="invoices" icon={<Receipt />} label="Tax invoices" count={invoices.meta.total} />
            ) : null}
            {payments ? (
              <Tab value="payments" icon={<Wallet />} label="Payments" count={payments.meta.total} />
            ) : null}
            {conversations ? (
              <Tab
                value="whatsapp"
                icon={<MessageCircle />}
                label="WhatsApp"
                count={conversations.meta.total}
              />
            ) : null}
            {followUps ? (
              <Tab
                value="follow-ups"
                icon={<CalendarClock />}
                label="Follow-ups"
                count={followUps.meta.total}
              />
            ) : null}
            <Tab value="notes" icon={<StickyNote />} label="Notes and activities" />
          </TabsList>
        </div>

        <TabsContent value="overview" className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="font-bold">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <Detail label="Customer ID" value={customer.customerNumber} />
                <Detail label="Customer type" value={CUSTOMER_TYPE_LABELS[customer.customerType]} />
                <Detail label="Mobile" value={formatPhone(customer.mobileE164)} />
                <Detail label="WhatsApp" value={formatPhone(customer.whatsappE164)} />
                <Detail label="E-mail" value={customer.email} />
                <Detail label="GSTIN" value={customer.gstin ?? 'Unregistered'} />
                <Detail label="PAN" value={customer.pan} />
                <Detail label="State" value={stateName(customer.stateCode)} />
                <Detail label="Country" value={customer.country === 'IN' ? 'India' : customer.country} />
                <Detail label="Created" value={formatDate(customer.createdAt, tz)} />
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="font-bold">Summary</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <Figure label="Enquiries" value={leads?.meta.total} />
              <Figure label="Quotations" value={quotations?.meta.total} />
              <Figure label="Tax invoices" value={invoices?.meta.total} />
              <Figure
                label="Outstanding"
                value={outstanding === null ? undefined : formatMoney((outstanding / 100).toFixed(2))}
                strong
              />
            </CardContent>
          </Card>
          <Card className="lg:col-span-3">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="font-bold">Addresses</CardTitle>
              {canEdit ? <AddressDialog action={saveAddress.bind(null, id, null)} /> : null}
            </CardHeader>
            <CardContent>
              {customer.addresses?.length ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {customer.addresses.map((address) => (
                    <li
                      key={address.id}
                      className="flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
                    >
                      <span className="flex gap-2">
                        <MapPin className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                        <span>
                          <span className="font-medium capitalize">{address.type}</span>
                          {address.isDefault ? (
                            <span className="text-muted-foreground"> (default)</span>
                          ) : null}
                          <br />
                          {address.line1}
                          {address.line2 ? `, ${address.line2}` : ''}
                          <br />
                          {address.city}
                          {address.pincode ? ` ${address.pincode}` : ''}, {stateName(address.stateCode)}
                        </span>
                      </span>
                      {canEdit && address.id ? (
                        <span className="flex">
                          <AddressDialog action={saveAddress.bind(null, id, address.id)} address={address} />
                          <RemoveDialog
                            action={removeAddress.bind(null, id, address.id)}
                            what="this address"
                          />
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No addresses yet.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="contacts">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="font-bold">Contacts</CardTitle>
              {canEdit ? <ContactDialog action={saveContact.bind(null, id, null)} /> : null}
            </CardHeader>
            <CardContent>
              {customer.contacts?.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Designation</TableHead>
                      <TableHead>Mobile</TableHead>
                      <TableHead>E-mail</TableHead>
                      <TableHead className="w-24" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customer.contacts.map((contact) => (
                      <TableRow key={contact.id}>
                        <TableCell className="font-medium">
                          {contact.name}
                          {contact.isPrimary ? (
                            <Badge variant="outline" className="ml-2">
                              Primary
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>{contact.designation}</TableCell>
                        <TableCell>{formatPhone(contact.mobileE164)}</TableCell>
                        <TableCell>{contact.email}</TableCell>
                        <TableCell className="text-right">
                          {canEdit ? (
                            <span className="inline-flex">
                              <ContactDialog
                                action={saveContact.bind(null, id, contact.id)}
                                contact={contact}
                              />
                              <RemoveDialog
                                action={removeContact.bind(null, id, contact.id)}
                                what={contact.name}
                              />
                            </span>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">No contacts yet.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {leads ? (
          <TabsContent value="enquiries">
            <ListCard empty="No enquiries linked to this customer." count={leads.data.length}>
              <TableHeader>
                <TableRow>
                  <TableHead>Lead</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Executive</TableHead>
                  <TableHead>Enquiry date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.data.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell>
                      <DocLink href={`/leads/${lead.id}`}>{lead.leadNumber}</DocLink>
                    </TableCell>
                    <TableCell>{SOURCE_LABELS[lead.source]}</TableCell>
                    <TableCell>
                      <LeadStatusBadge status={lead.status} />
                    </TableCell>
                    <TableCell>{lead.assignedTo?.name ?? 'Unassigned'}</TableCell>
                    <TableCell>{formatDate(lead.createdAt, tz)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        {leads ? (
          <TabsContent value="lead-history">
            <ListCard empty="No lead transfers for this customer." count={transfers.length}>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Lead</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transfers.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(t.createdAt, tz)}</TableCell>
                    <TableCell>{t.leadNumber}</TableCell>
                    <TableCell>{t.fromUser?.name ?? 'Unassigned'}</TableCell>
                    <TableCell className="font-medium">{t.toUser.name}</TableCell>
                    <TableCell className="text-sm">
                      {t.reason}
                      {t.remarks ? <span className="block text-muted-foreground">{t.remarks}</span> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        {quotations ? (
          <TabsContent value="quotations">
            <ListCard empty="No quotations yet." count={quotations.data.length}>
              <DocHeader columns={['Quotation', 'Date', 'Status']} />
              <TableBody>
                {quotations.data.map((q) => (
                  <TableRow key={q.id}>
                    <TableCell>
                      <DocLink href={`/quotations/${q.id}`}>
                        {q.quotationNumber}
                        {q.revision ? ` R${q.revision}` : ''}
                      </DocLink>
                    </TableCell>
                    <TableCell>{formatDate(q.quotationDate, 'UTC')}</TableCell>
                    <TableCell>
                      <StatusBadge status={q.status} label={QUOTATION_STATUS_LABELS[q.status]} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(q.grandTotal)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        {proformas ? (
          <TabsContent value="proformas">
            <ListCard empty="No proforma invoices yet." count={proformas.data.length}>
              <DocHeader columns={['Proforma', 'Date', 'Status']} />
              <TableBody>
                {proformas.data.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <DocLink href={`/proforma-invoices/${p.id}`}>{p.proformaNumber ?? 'Draft'}</DocLink>
                    </TableCell>
                    <TableCell>{p.proformaDate ? formatDate(p.proformaDate, 'UTC') : ''}</TableCell>
                    <TableCell>
                      <StatusBadge status={p.status} label={PROFORMA_STATUS_LABELS[p.status]} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(p.grandTotal)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        {invoices ? (
          <TabsContent value="invoices">
            <ListCard empty="No tax invoices yet." count={invoices.data.length}>
              <DocHeader columns={['Invoice', 'Date', 'Status']} />
              <TableBody>
                {invoices.data.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      <DocLink href={`/tax-invoices/${i.id}`}>{i.invoiceNumber ?? 'Draft'}</DocLink>
                    </TableCell>
                    <TableCell>{i.invoiceDate ? formatDate(i.invoiceDate, 'UTC') : ''}</TableCell>
                    <TableCell className="flex flex-wrap gap-1">
                      <StatusBadge status={i.status} label={INVOICE_STATUS_LABELS[i.status]} />
                      {i.status === 'issued' ? (
                        <StatusBadge
                          status={i.paymentStatus}
                          label={PAYMENT_STATUS_LABELS[i.paymentStatus]}
                        />
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(i.grandTotal)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        {payments ? (
          <TabsContent value="payments">
            <ListCard empty="No payments recorded." count={payments.data.length}>
              <DocHeader columns={['Receipt', 'Paid on', 'Method']} />
              <TableBody>
                {payments.data.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.receiptNumber}
                      {p.status === 'void' ? (
                        <Badge variant="secondary" className="ml-2">
                          Void
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>{formatDate(p.paidOn, 'UTC')}</TableCell>
                    <TableCell>{PAYMENT_METHOD_LABELS[p.method] ?? p.method}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(p.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        {conversations ? (
          <TabsContent value="whatsapp">
            <ListCard
              empty="No WhatsApp conversations linked to this customer."
              count={conversations.data.length}
            >
              <TableHeader>
                <TableRow>
                  <TableHead>Contact</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead>Last message from the customer</TableHead>
                  <TableHead>Service window</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {conversations.data.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <DocLink href={`/whatsapp?conversation=${c.id}`}>
                        {c.contactName ?? 'WhatsApp contact'}
                      </DocLink>
                    </TableCell>
                    <TableCell>{formatPhone(`+${c.contactWaId}`)}</TableCell>
                    <TableCell>{c.lastInboundAt ? formatDateTime(c.lastInboundAt, tz) : 'Never'}</TableCell>
                    <TableCell>{c.serviceWindowOpen ? 'Open' : 'Closed'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        {followUps ? (
          <TabsContent value="follow-ups">
            <ListCard empty="No follow-ups." count={followUps.data.length}>
              <TableHeader>
                <TableRow>
                  <TableHead>Due</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Remarks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {followUps.data.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(f.dueAt, tz)}</TableCell>
                    <TableCell>{CHANNEL_LABELS[f.channel] ?? f.channel}</TableCell>
                    <TableCell className="capitalize">{f.status}</TableCell>
                    <TableCell className="text-sm">{f.remarks}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ListCard>
          </TabsContent>
        ) : null}

        <TabsContent value="notes" className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="font-bold">Notes</CardTitle>
            </CardHeader>
            <CardContent className="text-sm whitespace-pre-line">
              {customer.notes || <span className="text-muted-foreground">No notes. Add them with Edit.</span>}
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="font-bold">Activity</CardTitle>
            </CardHeader>
            <CardContent>
              {timeline.length === 0 ? (
                <p className="text-sm text-muted-foreground">No activity yet.</p>
              ) : (
                <ol className="flex flex-col divide-y">
                  {timeline.map((event) => (
                    <li
                      key={`${event.type}-${event.id}`}
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                      <span>
                        <span className="font-medium">{event.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {formatDateTime(event.at, tz)} · {event.status.replace(/[_/]/g, ' ')}
                        </span>
                      </span>
                      {event.amount ? (
                        <span className="tabular-nums">{formatMoney(event.amount)}</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  );
}

function Tab({
  value,
  icon,
  label,
  count,
}: {
  value: string;
  icon: ReactNode;
  label: string;
  count?: number;
}) {
  return (
    <TabsTrigger value={value}>
      {icon} {label}
      {count ? <span className="ml-1 text-xs text-muted-foreground tabular-nums">{count}</span> : null}
    </TabsTrigger>
  );
}

function Detail({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">
        {value || <span className="font-normal text-muted-foreground">Not set</span>}
      </dd>
    </div>
  );
}

function Figure({ label, value, strong }: { label: string; value?: string | number; strong?: boolean }) {
  if (value === undefined) return null;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? 'text-lg font-black text-brand tabular-nums' : 'font-semibold tabular-nums'}>
        {value}
      </span>
    </div>
  );
}

function DocLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-brand-text hover:underline">
      {children}
    </Link>
  );
}

function DocHeader({ columns }: { columns: string[] }) {
  return (
    <TableHeader>
      <TableRow>
        {columns.map((column) => (
          <TableHead key={column}>{column}</TableHead>
        ))}
        <TableHead className="text-right">Amount</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function ListCard({ empty, count, children }: { empty: string; count: number; children: ReactNode }) {
  return (
    <Card className="py-0">
      {count === 0 ? (
        <CardContent className="py-8 text-center text-sm text-muted-foreground">{empty}</CardContent>
      ) : (
        <Table>{children}</Table>
      )}
    </Card>
  );
}
