'use server';

import { refresh } from 'next/cache';
import type { ActionState } from './action-state';
import { field, toActionState } from './actions';
import { api } from './api';
import type { ChatMessage, WhatsappTemplate } from './messaging';

export interface TemplateChoice {
  name: string;
  language: string;
  bodyParameters: string[];
}

const QUEUED =
  'Meta is temporarily unavailable, so the message is queued. It is sent automatically within the next minutes; its status shows in the conversation.';

/** The honest outcome of a send: only "sent" when Meta accepted it. */
function sendResult(message: { status: string }, sent: string): ActionState {
  return message.status === 'queued'
    ? { ok: true, code: 'QUEUED', message: QUEUED }
    : { ok: true, message: sent };
}

// ── Inbox ─────────────────────────────────────────────────────────────────────

export async function replyInConversation(
  conversationId: string,
  input: { text?: string; template?: TemplateChoice },
): Promise<ActionState> {
  let message: ChatMessage;
  try {
    message = await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: input.template
        ? { type: 'template', template: input.template }
        : { type: 'text', text: input.text },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return sendResult(message, 'Sent');
}

export async function retryMessage(messageId: string): Promise<ActionState> {
  let message: ChatMessage;
  try {
    message = await api<ChatMessage>(`/whatsapp/messages/${messageId}/retry`, { method: 'POST' });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return sendResult(message, 'Sent again');
}

export async function markConversationRead(conversationId: string): Promise<void> {
  try {
    await api(`/whatsapp/conversations/${conversationId}/read`, { method: 'POST' });
  } catch {
    // Read markers are a convenience; the inbox still works without one.
  }
}

export async function assignConversation(
  conversationId: string,
  assignedToId: string | null,
): Promise<ActionState> {
  try {
    await api(`/whatsapp/conversations/${conversationId}`, { method: 'PATCH', body: { assignedToId } });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: assignedToId ? 'Conversation assigned' : 'Conversation unassigned' };
}

export async function recordWhatsappConsent(input: {
  contact: string;
  status: 'opted_in' | 'opted_out';
  note: string;
  leadId?: string | null;
  customerId?: string | null;
}): Promise<ActionState> {
  try {
    await api('/consents', {
      method: 'POST',
      body: {
        channel: 'whatsapp',
        contact: input.contact,
        status: input.status,
        note: input.note.trim() || undefined,
        leadId: input.leadId ?? undefined,
        customerId: input.customerId ?? undefined,
      },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: input.status === 'opted_in' ? 'Opt-in recorded' : 'Opt-out recorded' };
}

/** Approved templates the CRM can fill, for the composer and send dialogs. */
export async function loadTemplates(header: 'document' | 'none' | 'any'): Promise<WhatsappTemplate[]> {
  try {
    const templates = await api<WhatsappTemplate[]>('/whatsapp/templates');
    return templates.filter(
      (t) =>
        t.sendable &&
        (header === 'any' || (header === 'document' ? t.header === 'DOCUMENT' : t.header !== 'DOCUMENT')),
    );
  } catch {
    return [];
  }
}

// ── Payment reminders ─────────────────────────────────────────────────────────

export async function reminderSuggestion(
  invoiceId: string,
): Promise<{ parameters: string[]; caption: string; balanceDue: string } | null> {
  try {
    return await api(`/tax-invoices/${invoiceId}/reminders/suggestion`);
  } catch {
    return null;
  }
}

export async function sendReminder(
  invoiceId: string,
  input:
    | { channel: 'email'; to: string; cc: string; message: string }
    | { channel: 'whatsapp'; phone: string; message: string; template?: TemplateChoice },
): Promise<ActionState> {
  const list = (value: string) =>
    value
      .split(/[,;\s]+/)
      .map((address) => address.trim())
      .filter(Boolean);
  let result: { status: string };
  try {
    result = await api<{ status: string }>(`/tax-invoices/${invoiceId}/reminders`, {
      method: 'POST',
      body:
        input.channel === 'email'
          ? {
              channel: 'email',
              to: list(input.to).length ? list(input.to) : undefined,
              cc: list(input.cc),
              message: input.message.trim() || undefined,
            }
          : {
              channel: 'whatsapp',
              phone: input.phone.trim() || undefined,
              message: input.message.trim() || undefined,
              template: input.template,
            },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  if (input.channel === 'email') return { ok: true, message: 'Reminder e-mailed with the invoice attached' };
  return sendResult(result, 'Reminder sent on WhatsApp');
}

// ── WhatsApp account (administrators) ─────────────────────────────────────────

export async function saveWhatsappAccount(_previous: ActionState, form: FormData): Promise<ActionState> {
  try {
    await api('/whatsapp/account', {
      method: 'PUT',
      body: {
        wabaId: field(form, 'wabaId'),
        phoneNumberId: field(form, 'phoneNumberId'),
        displayPhone: field(form, 'displayPhone'),
        accessToken: field(form, 'accessToken'),
        appSecret: field(form, 'appSecret'),
        webhookVerifyToken: field(form, 'webhookVerifyToken'),
      },
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return {
    ok: true,
    message: 'Saved. The token and secret are stored encrypted and will not be shown again.',
  };
}

export async function verifyWhatsappAccount(): Promise<ActionState> {
  let account: { connectionStatus: string; lastError: string | null };
  try {
    account = await api('/whatsapp/account/verify', { method: 'POST' });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return account.connectionStatus === 'connected'
    ? { ok: true, message: 'Meta confirmed the connection' }
    : { ok: false, message: `Meta did not confirm the connection: ${account.lastError ?? 'unknown error'}` };
}

export async function syncWhatsappTemplates(): Promise<ActionState> {
  let templates: unknown[];
  try {
    templates = await api<unknown[]>('/whatsapp/templates/sync', { method: 'POST' });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return {
    ok: true,
    message: `${templates.length} template${templates.length === 1 ? '' : 's'} downloaded from Meta`,
  };
}

export async function disconnectWhatsapp(): Promise<ActionState> {
  try {
    await api('/whatsapp/account', { method: 'DELETE' });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return { ok: true, message: 'WhatsApp disconnected' };
}
