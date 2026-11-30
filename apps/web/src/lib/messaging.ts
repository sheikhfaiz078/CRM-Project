/** WhatsApp and e-mail shapes returned by the CRM API, with display labels. */
import type { UserRef } from './types';

export type MessageStatus = 'received' | 'pending' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';

export interface WhatsappAccount {
  id: string;
  wabaId: string;
  phoneNumberId: string;
  displayPhone: string | null;
  connectionStatus: 'not_verified' | 'connected' | 'error';
  lastError: string | null;
  metaVerifiedStatus: string | null;
  lastCheckedAt: string | null;
  webhookPath: string;
  webhookUrl: string | null;
}

export interface WhatsappTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: 'pending' | 'approved' | 'rejected' | 'paused' | 'disabled';
  bodyText: string;
  parameters: string[];
  header: string;
  sendable: boolean;
  unsupportedReason: string | null;
  syncedAt: string;
}

export interface MessageContent {
  text?: string;
  template?: { name: string; language: string; bodyParameters: string[] };
  documentType?: string;
  number?: string | null;
  fileName?: string;
  caption?: string | null;
  purpose?: string;
  media?: { id: string | null; mimeType: string | null; fileName: string | null };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  emoji?: string;
  replyTo?: string;
  type?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  type: string;
  content: MessageContent;
  status: MessageStatus;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  statusAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
  sentBy: UserRef | null;
}

export interface ConversationSummary {
  id: string;
  contactWaId: string;
  contactName: string | null;
  unreadCount: number;
  lastInboundAt: string | null;
  lastMessageAt: string | null;
  serviceWindowOpen: boolean;
  serviceWindowEndsAt: string | null;
  lead: { id: string; leadNumber: string; contactName: string } | null;
  customer: { id: string; name: string; companyName: string | null } | null;
  assignedTo: UserRef | null;
  lastMessage: ChatMessage | null;
}

export interface ConversationDetail extends Omit<ConversationSummary, 'lastMessage'> {
  consent: {
    status: 'opted_in' | 'opted_out';
    source: string;
    note: string | null;
    recordedAt: string;
  } | null;
  canSend: boolean;
  canAssign: boolean;
}

export interface InboxSummary {
  unreadConversations: number;
  assignedToMe: number;
  unassigned: number;
  queuedMessages: number;
}

export interface LogMessage extends ChatMessage {
  conversation: {
    id: string;
    contactWaId: string;
    contactName: string | null;
    lead: { id: string; leadNumber: string } | null;
    customer: { id: string; name: string; companyName: string | null } | null;
  };
}

export type EmailStatus = 'sending' | 'sent' | 'failed' | 'delayed' | 'delivered' | 'bounced' | 'complained';

export interface EmailLogEntry {
  id: string;
  toAddresses: string[];
  ccAddresses: string[];
  subject: string;
  template: string;
  entityType: string | null;
  entityId: string | null;
  providerMessageId: string | null;
  status: EmailStatus;
  error: string | null;
  statusDetail: string | null;
  statusAt: string | null;
  createdAt: string;
  sentBy: UserRef | null;
  events?: { id: string; eventType: string; recipients: string[]; occurredAt: string }[];
}

export interface EmailProviderStatus {
  configured: boolean;
  region: string;
  fromAddress: string | null;
  fromName: string | null;
  configurationSet: string | null;
  eventsTopicConfigured: boolean;
  identity: {
    name: string;
    type: string | null;
    verifiedForSending: boolean;
    verificationStatus: string | null;
    dkimStatus: string | null;
    dkimRecords: { name: string; value: string }[];
    mailFromDomain: string | null;
    mailFromStatus: string | null;
  } | null;
  account: {
    sendingEnabled: boolean;
    productionAccess: boolean;
    max24HourSend: number | null;
    maxSendRate: number | null;
    sentLast24Hours: number | null;
  } | null;
  error: string | null;
  checkedAt: string;
  eventsWebhook: { path: string; url: string | null };
}

export interface PaymentReminder {
  id: string;
  channel: 'email' | 'whatsapp';
  balanceDue: string;
  createdAt: string;
  sentBy: UserRef | null;
  emailLog: {
    id: string;
    status: EmailStatus;
    statusDetail: string | null;
    error: string | null;
    toAddresses: string[];
  } | null;
  whatsappMessage: { id: string; status: MessageStatus; errorMessage: string | null } | null;
}

export const MESSAGE_STATUS_LABELS: Record<MessageStatus, string> = {
  received: 'Received',
  pending: 'Sending',
  queued: 'Queued for retry',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
};

export const EMAIL_STATUS_LABELS: Record<EmailStatus, string> = {
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
  delayed: 'Delayed',
  delivered: 'Delivered',
  bounced: 'Bounced',
  complained: 'Marked as spam',
};

export const EMAIL_TEMPLATE_LABELS: Record<string, string> = {
  custom: 'Message',
  quotation: 'Quotation',
  proforma_invoice: 'Proforma invoice',
  tax_invoice: 'Tax invoice',
  credit_note: 'Credit note',
  debit_note: 'Debit note',
  payment_reminder: 'Payment reminder',
};

/** Badge tone for delivery states: problems stand out, finished states are quiet. */
export function deliveryTone(status: string): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (['failed', 'bounced', 'complained'].includes(status)) return 'destructive';
  if (['read', 'delivered'].includes(status)) return 'secondary';
  if (['queued', 'pending', 'sending', 'delayed'].includes(status)) return 'outline';
  return 'default';
}

const DOCUMENT_LABELS: Record<string, string> = {
  quotation: 'Quotation',
  proforma_invoice: 'Proforma invoice',
  tax_invoice: 'Tax invoice',
  credit_note: 'Credit note',
  debit_note: 'Debit note',
};

/** One line describing a message, for lists and previews. */
export function messagePreview(message: Pick<ChatMessage, 'type' | 'content'>): string {
  const c = message.content;
  if (c.purpose === 'payment_reminder') return `Payment reminder ${c.number ?? ''}`.trim();
  if (c.documentType) return `${DOCUMENT_LABELS[c.documentType] ?? 'Document'} ${c.number ?? ''}`.trim();
  if (message.type === 'reaction') return 'Reacted to a message';
  if (c.text) return c.text;
  if (c.media?.fileName) return c.media.fileName;
  if (c.location) return [c.location.name, c.location.address].filter(Boolean).join(', ') || 'Location';
  if (c.template) return `Template ${c.template.name}`;
  return `(${c.type ?? message.type})`;
}

export function contactLabel(
  c: Pick<ConversationSummary, 'contactName' | 'contactWaId' | 'customer'>,
): string {
  return c.customer?.companyName ?? c.contactName ?? `+${c.contactWaId}`;
}

export function documentLabel(type: string | undefined): string {
  return type ? (DOCUMENT_LABELS[type] ?? 'Document') : 'Document';
}
