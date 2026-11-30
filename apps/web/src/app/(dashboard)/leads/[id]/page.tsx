import type { Metadata } from 'next';
import {
  ArrowRightLeft,
  CalendarClock,
  FileText,
  Mail,
  MessageCircle,
  MessagesSquare,
  NotebookPen,
  Phone,
  QrCode,
  Settings2,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { LeadStatusBadge, PriorityBadge } from '@/components/crm/badges';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { ActivityForm } from '@/components/leads/activity-form';
import {
  AssignDialog,
  CompleteFollowUpDialog,
  ConvertLeadDialog,
  RescheduleFollowUpDialog,
  ScheduleFollowUpDialog,
  StatusDialog,
  TransferDialog,
} from '@/components/leads/lead-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import {
  ASSIGNMENT_LABELS,
  CHANNEL_LABELS,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPhone,
  PRIORITY_LABELS,
  SOURCE_LABELS,
  stateName,
} from '@/lib/format';
import { can, getSession } from '@/lib/session-data';
import type {
  Customer,
  FollowUp,
  Lead,
  LeadActivity,
  LeadAssignment,
  LeadTransfer,
  Member,
  Page,
  Quotation,
  WhatsappConversation,
  WhatsappMessage,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  addLeadActivity,
  assignLead,
  changeLeadStatus,
  completeFollowUp,
  convertLead,
  rescheduleFollowUp,
  scheduleFollowUp,
  transferLead,
} from '../actions';

export const metadata: Metadata = { title: 'Lead' };

/** Returns null instead of failing when the user lacks access to an optional section. */
async function optional<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

export default function LeadPage({ params }: PageProps<'/leads/[id]'>) {
  return (
    <Suspense fallback={<LeadSkeleton />}>
      <LeadDetail params={params} />
    </Suspense>
  );
}

async function LeadDetail({ params }: { params: PageProps<'/leads/[id]'>['params'] }) {
  const { id } = await params;
  const session = await getSession();
  const lead = await optional(api<Lead>(`/leads/${id}`));
  if (!lead) {
    notFound();
  }
  const tz = session.organization.timezone;
  const canUpdate = can(session, 'lead.update');
  const needsExecutives = can(session, 'lead.assign') || can(session, 'lead.transfer');

  const [activities, assignments, transfers, followUps, quotations, conversations, customer, executives] =
    await Promise.all([
      api<LeadActivity[]>(`/leads/${id}/activities`),
      api<LeadAssignment[]>(`/leads/${id}/assignments`),
      api<LeadTransfer[]>(`/leads/${id}/transfers`),
      can(session, 'follow_up.read')
        ? optional(
            api<Page<FollowUp>>('/follow-ups', { query: { leadId: id, pageSize: 100, sort: '-dueAt' } }),
          )
        : null,
      can(session, 'quotation.read')
        ? optional(api<Page<Quotation>>('/quotations', { query: { leadId: id, pageSize: 50 } }))
        : null,
      can(session, 'whatsapp.read')
        ? optional(
            api<Page<WhatsappConversation>>('/whatsapp/conversations', {
              query: { leadId: id, pageSize: 5 },
            }),
          )
        : null,
      lead.customerId && can(session, 'customer.read')
        ? optional(api<Customer>(`/customers/${lead.customerId}`))
        : null,
      needsExecutives
        ? optional(
            api<Page<Member>>('/users', {
              query: { permission: 'lead.receive', status: 'active', pageSize: 100 },
            }),
          )
        : null,
    ]);
  const conversation = conversations?.data[0];
  const messages = conversation
    ? await optional(api<WhatsappMessage[]>(`/whatsapp/conversations/${conversation.id}/messages`))
    : null;

  const executiveOptions = (executives?.data ?? [])
    .filter((m) => m.id !== lead.assignedTo?.id)
    .map((m) => ({ value: m.id, label: m.name }));
  const currentAssignment = assignments.find((a) => a.unassignedAt === null);
  const enquiry = activities.find((a) => typeof a.data?.enquiryNumber === 'string');
  const pendingFollowUps = (followUps?.data ?? []).filter((f) => f.status === 'pending').length;
  const closed = lead.status === 'won' || lead.status === 'lost';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: '/leads', label: 'Leads' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {lead.contactName}
            <LeadStatusBadge status={lead.status} />
            <PriorityBadge priority={lead.priority} />
          </span>
        }
        description={
          <span>
            {lead.leadNumber} · created {formatDateTime(lead.createdAt, tz)}
            {lead.createdBy ? ` by ${lead.createdBy.name}` : ''}
          </span>
        }
        actions={
          <>
            {/* Keyed by status so the dialog starts from the saved status after every change. */}
            {canUpdate ? (
              <StatusDialog
                key={lead.status}
                action={changeLeadStatus.bind(null, lead.id)}
                current={lead.status}
              />
            ) : null}
            {!lead.assignedTo && !closed && can(session, 'lead.assign') ? (
              <AssignDialog action={assignLead.bind(null, lead.id)} executives={executiveOptions} />
            ) : null}
            {lead.assignedTo && !closed && can(session, 'lead.transfer') ? (
              <TransferDialog
                action={transferLead.bind(null, lead.id)}
                executives={executiveOptions}
                currentOwner={lead.assignedTo.name}
              />
            ) : null}
            {!lead.customerId && canUpdate && can(session, 'customer.create') ? (
              <ConvertLeadDialog action={convertLead.bind(null, lead.id)} />
            ) : null}
          </>
        }
      />

      {lead.status === 'lost' && lead.lostReason ? (
        <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Lost: {lead.lostReason}
        </p>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="grid content-start gap-6 md:grid-cols-2 xl:grid-cols-1">
          <InfoCard icon={<UserRound />} title="Customer details">
            <InfoRow label="Contact">{lead.contactName}</InfoRow>
            <InfoRow label="Company">{lead.companyName}</InfoRow>
            <InfoRow label="Mobile">
              {lead.mobileE164 ? (
                <a
                  href={`tel:${lead.mobileE164}`}
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <Phone className="size-3.5" />
                  {formatPhone(lead.mobileE164)}
                </a>
              ) : null}
            </InfoRow>
            <InfoRow label="WhatsApp">{formatPhone(lead.whatsappE164)}</InfoRow>
            <InfoRow label="E-mail">
              {lead.email ? (
                <a
                  href={`mailto:${lead.email}`}
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <Mail className="size-3.5" />
                  {lead.email}
                </a>
              ) : null}
            </InfoRow>
            <InfoRow label="Location">
              {[lead.city, stateName(lead.stateCode)].filter(Boolean).join(', ')}
            </InfoRow>
            <InfoRow label="Customer">
              {lead.customer ? (
                <span>
                  {lead.customer.name} ({lead.customer.customerNumber})
                  {customer?.gstin ? (
                    <span className="block text-xs text-muted-foreground">GSTIN {customer.gstin}</span>
                  ) : null}
                </span>
              ) : (
                <span className="text-muted-foreground">Not converted yet</span>
              )}
            </InfoRow>
          </InfoCard>

          <InfoCard icon={<QrCode />} title="Lead source">
            <InfoRow label="Source">{SOURCE_LABELS[lead.source]}</InfoRow>
            {lead.qrCode ? (
              <>
                <InfoRow label="Campaign">
                  {can(session, 'qr.read') ? (
                    <Link
                      href={`/qr-campaigns/${lead.qrCode.campaign.id}`}
                      className="text-primary hover:underline"
                    >
                      {lead.qrCode.campaign.name}
                    </Link>
                  ) : (
                    lead.qrCode.campaign.name
                  )}
                </InfoRow>
                <InfoRow label="QR code">{lead.qrCode.label}</InfoRow>
              </>
            ) : null}
            <InfoRow label="Enquiry">{enquiry ? String(enquiry.data?.enquiryNumber) : null}</InfoRow>
            <InfoRow label="Received">{formatDateTime(lead.createdAt, tz)}</InfoRow>
          </InfoCard>

          <InfoCard icon={<Users />} title="Assigned executive">
            {lead.assignedTo ? (
              <>
                <InfoRow label="Executive">{lead.assignedTo.name}</InfoRow>
                <InfoRow label="Since">
                  {currentAssignment ? formatDateTime(currentAssignment.assignedAt, tz) : null}
                </InfoRow>
                <InfoRow label="How">
                  {currentAssignment ? ASSIGNMENT_LABELS[currentAssignment.method] : null}
                </InfoRow>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Not assigned yet.</p>
            )}
            <InfoRow label="Last contact">
              {formatDateTime(lead.lastContactedAt, tz) || 'Not contacted yet'}
            </InfoRow>
            <InfoRow label="Next follow-up">
              {formatDateTime(lead.nextFollowUpAt, tz) || 'None scheduled'}
            </InfoRow>
          </InfoCard>

          <InfoCard icon={<Settings2 />} title="Product requirements">
            <InfoRow label="Product">
              {lead.product ? `${lead.product.name} (${lead.product.sku})` : 'Not decided'}
            </InfoRow>
            <InfoRow label="Quantity">{lead.quantity}</InfoRow>
            <InfoRow label="Est. value">{formatMoney(lead.estimatedValue)}</InfoRow>
            {lead.requirement ? <p className="text-sm whitespace-pre-line">{lead.requirement}</p> : null}
          </InfoCard>
        </div>

        <div className="xl:col-span-2">
          <Tabs defaultValue="activity" className="gap-4">
            {/* On narrow screens the tabs wrap onto a second row; the list grows with them. */}
            <TabsList className="w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto *:h-7 *:flex-none">
              <TabsTrigger value="activity">
                <NotebookPen /> Notes & activity
              </TabsTrigger>
              <TabsTrigger value="follow-ups">
                <CalendarClock /> Follow-ups
                {pendingFollowUps > 0 ? <Badge variant="secondary">{pendingFollowUps}</Badge> : null}
              </TabsTrigger>
              <TabsTrigger value="whatsapp">
                <MessageCircle /> WhatsApp
              </TabsTrigger>
              <TabsTrigger value="quotations">
                <FileText /> Quotations
              </TabsTrigger>
              <TabsTrigger value="ownership">
                <ArrowRightLeft /> Transfer history
              </TabsTrigger>
            </TabsList>

            <TabsContent value="activity" className="flex flex-col gap-4">
              {canUpdate && !closed ? <ActivityForm action={addLeadActivity.bind(null, lead.id)} /> : null}
              <ol className="flex flex-col">
                {activities.map((activity, index) => (
                  <li key={activity.id} className="relative flex gap-3 pb-5">
                    {index < activities.length - 1 ? (
                      <span className="absolute top-7 bottom-0 left-3.5 w-px bg-border" aria-hidden />
                    ) : null}
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground">
                      <ActivityIcon type={activity.type} />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
                      <p className="text-sm whitespace-pre-line">{activity.summary}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(activity.createdAt, tz)}
                        {activity.user ? ` · ${activity.user.name}` : ' · System'}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </TabsContent>

            <TabsContent value="follow-ups" className="flex flex-col gap-4">
              {followUps === null ? (
                <p className="text-sm text-muted-foreground">You do not have access to follow-ups.</p>
              ) : (
                <>
                  {can(session, 'follow_up.manage') && !closed ? (
                    <div className="flex justify-end">
                      <ScheduleFollowUpDialog action={scheduleFollowUp.bind(null, lead.id)} />
                    </div>
                  ) : null}
                  {followUps.data.length === 0 ? (
                    <EmptyState icon={<CalendarClock />} title="No follow-ups yet">
                      Schedule one so the team gets a reminder.
                    </EmptyState>
                  ) : (
                    <ul className="flex flex-col divide-y rounded-lg border">
                      {followUps.data.map((followUp) => (
                        <li
                          key={followUp.id}
                          className="flex flex-wrap items-start justify-between gap-3 p-3"
                        >
                          <div className="flex min-w-0 flex-col gap-1">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                              {formatDateTime(followUp.dueAt, tz)}
                              <Badge variant="outline">
                                {CHANNEL_LABELS[followUp.channel] ?? followUp.channel}
                              </Badge>
                              <FollowUpStatus followUp={followUp} />
                            </p>
                            {followUp.remarks ? (
                              <p className="text-sm text-muted-foreground">{followUp.remarks}</p>
                            ) : null}
                            {followUp.outcome ? <p className="text-sm">Outcome: {followUp.outcome}</p> : null}
                            <p className="text-xs text-muted-foreground">
                              {followUp.assignedTo.name} · {PRIORITY_LABELS[followUp.priority]} priority
                              {followUp.rescheduleCount > 0
                                ? ` · rescheduled ${followUp.rescheduleCount}x`
                                : ''}
                            </p>
                          </div>
                          {followUp.status === 'pending' && can(session, 'follow_up.manage') ? (
                            <div className="flex gap-1">
                              <RescheduleFollowUpDialog action={rescheduleFollowUp.bind(null, followUp.id)} />
                              <CompleteFollowUpDialog action={completeFollowUp.bind(null, followUp.id)} />
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </TabsContent>

            <TabsContent value="whatsapp">
              {conversations === null ? (
                <p className="text-sm text-muted-foreground">
                  You do not have access to WhatsApp conversations.
                </p>
              ) : !conversation || !messages || messages.length === 0 ? (
                <EmptyState icon={<MessagesSquare />} title="No WhatsApp conversation yet">
                  Messages sent to or received from{' '}
                  {formatPhone(lead.whatsappE164 ?? lead.mobileE164) || 'this lead'} appear here.
                </EmptyState>
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-2 text-base">
                      {conversation.contactName ?? `+${conversation.contactWaId}`}
                      <span className="flex items-center gap-2">
                        <Badge variant={conversation.serviceWindowOpen ? 'secondary' : 'outline'}>
                          {conversation.serviceWindowOpen ? '24-hour window open' : 'Templates only'}
                        </Badge>
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/whatsapp?c=${conversation.id}`}>Open in inbox</Link>
                        </Button>
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ol className="flex flex-col gap-2">
                      {messages.map((message) => (
                        <li
                          key={message.id}
                          className={cn(
                            'max-w-[85%] rounded-lg px-3 py-2 text-sm',
                            message.direction === 'outbound'
                              ? 'self-end bg-primary/10'
                              : 'self-start bg-muted',
                          )}
                        >
                          <p className="whitespace-pre-line">
                            {message.content.text ??
                              (message.content.template
                                ? `Template: ${message.content.template.name}`
                                : `(${message.type})`)}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {formatDateTime(message.createdAt, tz)}
                            {message.direction === 'outbound' ? ` · ${message.status}` : ''}
                            {message.sentBy ? ` · ${message.sentBy.name}` : ''}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="quotations">
              {quotations === null ? (
                <p className="text-sm text-muted-foreground">You do not have access to quotations.</p>
              ) : quotations.data.length === 0 ? (
                <EmptyState icon={<FileText />} title="No quotations yet">
                  Quotations created for this lead are listed here.
                </EmptyState>
              ) : (
                <Card className="py-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Number</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Owner</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {quotations.data.map((q) => (
                        <TableRow key={q.id}>
                          <TableCell className="font-medium">
                            {q.quotationNumber}
                            {q.revision ? ` R${q.revision}` : ''}
                          </TableCell>
                          <TableCell>{formatDate(q.quotationDate, 'UTC')}</TableCell>
                          <TableCell className="capitalize">{q.status}</TableCell>
                          <TableCell>{q.owner?.name}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatMoney(q.grandTotal)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="ownership" className="flex flex-col gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Owners</CardTitle>
                </CardHeader>
                <CardContent>
                  {assignments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">This lead has never been assigned.</p>
                  ) : (
                    <ol className="flex flex-col divide-y">
                      {assignments.map((a) => (
                        <li
                          key={a.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                        >
                          <span className="flex items-center gap-2">
                            <span className="font-medium">{a.user.name}</span>
                            <Badge variant="outline">{ASSIGNMENT_LABELS[a.method] ?? a.method}</Badge>
                            {a.unassignedAt === null ? <Badge variant="secondary">Current</Badge> : null}
                          </span>
                          <span className="text-muted-foreground">
                            {formatDateTime(a.assignedAt, tz)}
                            {a.unassignedAt ? ` to ${formatDateTime(a.unassignedAt, tz)}` : ' onwards'}
                            {a.assignedBy ? ` · by ${a.assignedBy.name}` : ''}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Transfers ({transfers.length})</CardTitle>
                </CardHeader>
                <CardContent>
                  {transfers.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No transfers.</p>
                  ) : (
                    <ol className="flex flex-col divide-y">
                      {transfers.map((t) => (
                        <li key={t.id} className="flex flex-col gap-1 py-2 text-sm">
                          <span>
                            <span className="font-medium">{t.fromUser?.name ?? 'Unassigned'}</span> to{' '}
                            <span className="font-medium">{t.toUser.name}</span>
                          </span>
                          <span>Reason: {t.reason}</span>
                          {t.remarks ? (
                            <span className="text-muted-foreground">Remarks: {t.remarks}</span>
                          ) : null}
                          <span className="text-xs text-muted-foreground">
                            {formatDateTime(t.createdAt, tz)} · by {t.transferredBy.name}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

function InfoCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base [&_svg]:size-4 [&_svg]:text-muted-foreground">
          {icon}
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">{children}</CardContent>
    </Card>
  );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words">
        {children || <span className="text-muted-foreground">Not given</span>}
      </span>
    </div>
  );
}

function ActivityIcon({ type }: { type: string }) {
  const className = 'size-3.5';
  switch (type) {
    case 'call':
      return <Phone className={className} />;
    case 'email':
      return <Mail className={className} />;
    case 'whatsapp':
      return <MessageCircle className={className} />;
    case 'follow_up':
      return <CalendarClock className={className} />;
    case 'assignment':
    case 'transfer':
      return <ArrowRightLeft className={className} />;
    case 'quotation':
      return <FileText className={className} />;
    case 'note':
    case 'meeting':
      return <NotebookPen className={className} />;
    default:
      return <Settings2 className={className} />;
  }
}

function FollowUpStatus({ followUp }: { followUp: FollowUp }) {
  if (followUp.status === 'done')
    return <Badge className="border-transparent bg-success/15 text-success">Done</Badge>;
  if (followUp.status === 'cancelled') return <Badge variant="outline">Cancelled</Badge>;
  if (followUp.isOverdue) return <Badge variant="destructive">Overdue</Badge>;
  return <Badge variant="secondary">Pending</Badge>;
}

function LeadSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-16 w-1/2" />
      <div className="grid gap-6 xl:grid-cols-3">
        <Skeleton className="h-[36rem]" />
        <Skeleton className="h-[36rem] xl:col-span-2" />
      </div>
    </div>
  );
}
