import type { Metadata } from 'next';
import {
  CircleAlert,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Image as ImageIcon,
  List,
  MapPin,
  MessagesSquare,
  Paperclip,
  Search,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState, PageHeader } from '@/components/crm/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AssignControl,
  Composer,
  ConsentDialog,
  InboxLive,
  RetryButton,
} from '@/components/whatsapp/inbox-controls';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatPhone } from '@/lib/format';
import {
  contactLabel,
  documentLabel,
  MESSAGE_STATUS_LABELS,
  messagePreview,
  type ChatMessage,
  type ConversationDetail,
  type ConversationSummary,
  type InboxSummary,
  type WhatsappAccount,
} from '@/lib/messaging';
import { loadTemplates } from '@/lib/messaging-actions';
import { can, getSession } from '@/lib/session-data';
import type { Member, Page } from '@/lib/types';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'WhatsApp' };

const VIEWS = ['all', 'mine', 'unassigned', 'unread'] as const;
type View = (typeof VIEWS)[number];

export default function WhatsappPage({ searchParams }: PageProps<'/whatsapp'>) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-[40rem] w-full" />}>
        <Inbox searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function optional<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 422].includes(error.status)) return null;
    throw error;
  }
}

async function Inbox({ searchParams }: { searchParams: PageProps<'/whatsapp'>['searchParams'] }) {
  const params = await searchParams;
  const session = await getSession();
  if (!can(session, 'whatsapp.read')) {
    return (
      <>
        <PageHeader title="WhatsApp" />
        <p className="text-sm text-muted-foreground">You do not have access to WhatsApp conversations.</p>
      </>
    );
  }
  const view: View = VIEWS.find((v) => v === params.view) ?? 'all';
  const q = typeof params.q === 'string' ? params.q.trim() : '';
  const selectedId = typeof params.c === 'string' ? params.c : undefined;
  const timeZone = session.organization.timezone;

  const account = await api<WhatsappAccount | null>('/whatsapp/account');
  const summary = await api<InboxSummary>('/whatsapp/inbox-summary');
  const conversations = await api<Page<ConversationSummary>>('/whatsapp/conversations', {
    query: {
      pageSize: 50,
      q: q || undefined,
      assigned: view === 'mine' ? 'me' : view === 'unassigned' ? 'unassigned' : undefined,
      unread: view === 'unread' ? 'true' : undefined,
    },
  });
  const selected = selectedId
    ? await optional(api<ConversationDetail>(`/whatsapp/conversations/${selectedId}`))
    : null;
  const messages = selected
    ? await api<ChatMessage[]>(`/whatsapp/conversations/${selected.id}/messages`)
    : [];
  const templates = selected?.canSend ? await loadTemplates('none') : [];
  const members =
    selected?.canAssign && can(session, 'user.read')
      ? await optional(
          api<Page<Member>>('/users', {
            query: { permission: 'whatsapp.read', status: 'active', pageSize: 100 },
          }),
        )
      : null;

  const link = (next: { view?: View; c?: string }) => {
    const search = new URLSearchParams();
    const v = next.view ?? view;
    if (v !== 'all') search.set('view', v);
    if (q) search.set('q', q);
    if (next.c) search.set('c', next.c);
    const text = search.toString();
    return text ? `/whatsapp?${text}` : '/whatsapp';
  };
  const tabs: { view: View; label: string; count?: number }[] = [
    { view: 'all', label: 'All' },
    { view: 'mine', label: 'Mine', count: summary.assignedToMe },
    { view: 'unassigned', label: 'Unassigned', count: summary.unassigned },
    { view: 'unread', label: 'Unread', count: summary.unreadConversations },
  ];

  return (
    <>
      <PageHeader
        title="WhatsApp"
        description={
          account
            ? `Inbox for ${account.displayPhone ?? 'your WhatsApp Business number'}. Replies within 24 hours of the customer's last message can be free text; after that only approved templates.`
            : 'Conversations with leads and customers on WhatsApp.'
        }
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/whatsapp/messages">
                <List data-icon="inline-start" />
                Message log
                {summary.queuedMessages ? (
                  <Badge variant="outline">{summary.queuedMessages} queued</Badge>
                ) : null}
              </Link>
            </Button>
            {can(session, 'whatsapp.configure') ? (
              <Button asChild variant="outline">
                <Link href="/settings/messaging">
                  <Settings data-icon="inline-start" />
                  Set-up
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <InboxLive conversationId={selected?.id} unread={selected?.unreadCount ?? 0} />
      {!account ? (
        <Card className="flex-row items-start gap-3 px-4 py-3 text-sm">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <p>
            WhatsApp is not connected yet, so nothing can be sent or received.{' '}
            {can(session, 'whatsapp.configure') ? (
              <Link href="/settings/messaging" className="text-primary hover:underline">
                Connect your WhatsApp Business number
              </Link>
            ) : (
              'Ask an administrator to connect the WhatsApp Business number.'
            )}
          </p>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="gap-0 overflow-hidden py-0">
          <nav aria-label="Inbox views" className="flex gap-1 border-b p-2">
            {tabs.map((tab) => (
              <Link
                key={tab.view}
                href={link({ view: tab.view })}
                aria-current={tab.view === view ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-1 rounded-md px-2 py-1 text-sm',
                  tab.view === view ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted/60',
                )}
              >
                {tab.label}
                {tab.count ? <span className="text-xs tabular-nums">{tab.count}</span> : null}
              </Link>
            ))}
          </nav>
          <form method="get" action="/whatsapp" className="flex gap-2 border-b p-2">
            {view !== 'all' ? <input type="hidden" name="view" value={view} /> : null}
            <Input
              name="q"
              defaultValue={q}
              placeholder="Name, number or lead"
              aria-label="Search conversations"
            />
            <Button type="submit" variant="outline" size="icon" aria-label="Search">
              <Search />
            </Button>
          </form>
          {conversations.data.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No conversations here.</p>
          ) : (
            <ul className="max-h-[38rem] divide-y overflow-y-auto">
              {conversations.data.map((c) => (
                <li key={c.id}>
                  <Link
                    href={link({ c: c.id })}
                    aria-current={c.id === selected?.id ? 'true' : undefined}
                    className={cn(
                      'flex flex-col gap-0.5 px-3 py-2.5 hover:bg-muted/60',
                      c.id === selected?.id && 'bg-muted',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={cn('truncate text-sm', c.unreadCount ? 'font-semibold' : 'font-medium')}
                      >
                        {contactLabel(c)}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatDateTime(c.lastMessageAt, timeZone)}
                      </span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-muted-foreground">
                        {c.lastMessage
                          ? `${c.lastMessage.direction === 'outbound' ? 'You: ' : ''}${messagePreview(c.lastMessage)}`
                          : formatPhone(`+${c.contactWaId}`)}
                      </span>
                      {c.unreadCount ? (
                        <Badge className="shrink-0" aria-label={`${c.unreadCount} unread`}>
                          {c.unreadCount}
                        </Badge>
                      ) : null}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {c.assignedTo ? c.assignedTo.name : 'Unassigned'}
                      {c.serviceWindowOpen ? ' · window open' : ''}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="min-h-[32rem] gap-0 overflow-hidden py-0">
          {selected ? (
            <Conversation
              conversation={selected}
              messages={messages}
              templates={templates}
              members={members?.data ?? null}
              timeZone={timeZone}
              connected={Boolean(account)}
              canRecordConsent={can(session, 'consent.manage')}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState icon={<MessagesSquare />} title="Choose a conversation">
                Messages from customers appear here as they arrive. New numbers start unassigned until a
                manager assigns them.
              </EmptyState>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function Conversation({
  conversation: c,
  messages,
  templates,
  members,
  timeZone,
  connected,
  canRecordConsent,
}: {
  conversation: ConversationDetail;
  messages: ChatMessage[];
  templates: Awaited<ReturnType<typeof loadTemplates>>;
  members: Member[] | null;
  timeZone: string;
  connected: boolean;
  canRecordConsent: boolean;
}) {
  const phone = `+${c.contactWaId}`;
  const consent = c.consent?.status;
  return (
    <>
      <div className="flex flex-col gap-3 border-b p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{contactLabel(c)}</h2>
            <p className="text-sm text-muted-foreground">
              {formatPhone(phone)}
              {c.contactName && c.customer?.companyName ? ` · ${c.contactName}` : ''}
              {c.lead ? (
                <>
                  {' · '}
                  <Link href={`/leads/${c.lead.id}`} className="text-primary hover:underline">
                    Lead {c.lead.leadNumber}
                  </Link>
                </>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={c.serviceWindowOpen ? 'secondary' : 'outline'}>
              {c.serviceWindowOpen && c.serviceWindowEndsAt
                ? `Window open until ${formatDateTime(c.serviceWindowEndsAt, timeZone)}`
                : 'Templates only'}
            </Badge>
            <Badge
              variant={
                consent === 'opted_out' ? 'destructive' : consent === 'opted_in' ? 'secondary' : 'outline'
              }
            >
              {consent === 'opted_out'
                ? 'Opted out'
                : consent === 'opted_in'
                  ? 'Opted in'
                  : 'No opt-in recorded'}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {c.canAssign && members ? (
            <AssignControl
              key={`${c.id}-${c.assignedTo?.id ?? 'none'}`}
              conversationId={c.id}
              current={c.assignedTo?.id ?? null}
              members={members.map((m) => ({ id: m.id, name: m.name }))}
            />
          ) : (
            <span className="text-muted-foreground">Assigned to {c.assignedTo?.name ?? 'nobody yet'}</span>
          )}
          {canRecordConsent ? (
            <>
              {consent !== 'opted_in' ? (
                <ConsentDialog
                  key={`${c.id}-in`}
                  contact={phone}
                  status="opted_in"
                  leadId={c.lead?.id ?? null}
                  customerId={c.customer?.id ?? null}
                />
              ) : null}
              {consent !== 'opted_out' ? (
                <ConsentDialog
                  key={`${c.id}-out`}
                  contact={phone}
                  status="opted_out"
                  leadId={c.lead?.id ?? null}
                  customerId={c.customer?.id ?? null}
                />
              ) : null}
            </>
          ) : null}
          {c.consent?.note ? (
            <span className="text-xs text-muted-foreground">Consent: {c.consent.note}</span>
          ) : null}
        </div>
      </div>

      <div className="flex max-h-[32rem] min-h-64 flex-1 flex-col-reverse overflow-y-auto p-4">
        <ol className="flex flex-col gap-2">
          {messages.map((message) => (
            <Bubble
              key={message.id}
              message={message}
              timeZone={timeZone}
              canRetry={c.canSend && connected}
            />
          ))}
        </ol>
      </div>

      {!connected ? null : !c.canSend ? (
        <p className="border-t p-4 text-sm text-muted-foreground">
          You can read this conversation; only the people it is assigned to (and their managers) can reply.
        </p>
      ) : consent === 'opted_out' ? (
        <p className="border-t p-4 text-sm text-muted-foreground">
          This contact opted out of WhatsApp messages. Nothing can be sent until they opt in again (for
          example by replying START).
        </p>
      ) : (
        <Composer
          // A fresh composer (and message) for each conversation.
          key={c.id}
          conversationId={c.id}
          windowOpen={c.serviceWindowOpen}
          optedIn={consent === 'opted_in'}
          templates={templates}
          suggestions={[c.contactName ?? c.customer?.name ?? '']}
        />
      )}
    </>
  );
}

function StatusLine({ message, timeZone }: { message: ChatMessage; timeZone: string }) {
  if (message.direction === 'inbound') return null;
  const icon =
    message.status === 'read' ? (
      <CheckCheck className="size-3.5 text-primary" aria-hidden />
    ) : message.status === 'delivered' ? (
      <CheckCheck className="size-3.5" aria-hidden />
    ) : message.status === 'sent' ? (
      <Check className="size-3.5" aria-hidden />
    ) : message.status === 'failed' ? (
      <CircleAlert className="size-3.5 text-destructive" aria-hidden />
    ) : (
      <Clock className="size-3.5" aria-hidden />
    );
  return (
    <span className="inline-flex items-center gap-1">
      {icon}
      {MESSAGE_STATUS_LABELS[message.status]}
      {message.status === 'read' && message.readAt ? ` ${formatDateTime(message.readAt, timeZone)}` : ''}
      {message.status === 'queued' && message.nextAttemptAt
        ? `, next try ${formatDateTime(message.nextAttemptAt, timeZone)} (attempt ${message.attempts + 1} of 5)`
        : ''}
    </span>
  );
}

function Bubble({
  message,
  timeZone,
  canRetry,
}: {
  message: ChatMessage;
  timeZone: string;
  canRetry: boolean;
}) {
  const c = message.content;
  const outbound = message.direction === 'outbound';
  const media = c.media?.id ? `/whatsapp/media/${message.id}` : null;
  return (
    <li
      className={cn(
        'flex max-w-[85%] flex-col gap-1 rounded-lg px-3 py-2 text-sm',
        outbound ? 'self-end bg-primary/10' : 'self-start bg-muted',
        message.status === 'failed' && 'ring-1 ring-destructive/40',
      )}
    >
      {c.template ? (
        <span className="text-xs font-medium text-muted-foreground">Template {c.template.name}</span>
      ) : null}
      {c.purpose === 'payment_reminder' ? (
        <span className="text-xs font-medium text-muted-foreground">Payment reminder</span>
      ) : null}
      {c.documentType && message.type === 'document' ? (
        <span className="flex items-center gap-1.5 font-medium">
          <FileText className="size-4" aria-hidden />
          {documentLabel(c.documentType)} {c.number}
        </span>
      ) : null}
      {media ? (
        <a
          href={media}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 text-primary hover:underline"
        >
          {message.type === 'image' || message.type === 'sticker' ? (
            <ImageIcon className="size-4" aria-hidden />
          ) : (
            <Paperclip className="size-4" aria-hidden />
          )}
          {c.media?.fileName ?? (message.type === 'image' ? 'View photo' : `Open ${message.type}`)}
        </a>
      ) : null}
      {message.type === 'location' && c.location ? (
        <span className="flex items-center gap-1.5">
          <MapPin className="size-4" aria-hidden />
          {[c.location.name, c.location.address].filter(Boolean).join(', ') || 'Shared a location'}
        </span>
      ) : null}
      {message.type === 'reaction' ? (
        <span className="text-muted-foreground">Reacted {c.emoji ?? ''}</span>
      ) : c.text || c.caption ? (
        <p className="whitespace-pre-line">{c.text ?? c.caption}</p>
      ) : !media && !c.documentType && message.type !== 'location' ? (
        <p className="text-muted-foreground">({c.type ?? message.type})</p>
      ) : null}
      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span>
          {/* Received messages carry Meta's timestamp; ours are shown when they were written. */}
          {formatDateTime(outbound ? message.createdAt : (message.statusAt ?? message.createdAt), timeZone)}
        </span>
        {message.sentBy ? <span>{message.sentBy.name}</span> : null}
        <StatusLine message={message} timeZone={timeZone} />
      </span>
      {message.status === 'failed' ? (
        <span className="flex flex-wrap items-end justify-between gap-2">
          <span className="text-xs text-destructive">
            {message.errorMessage ?? 'Meta did not accept the message'}
          </span>
          {canRetry ? <RetryButton messageId={message.id} /> : null}
        </span>
      ) : null}
    </li>
  );
}
