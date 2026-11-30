'use client';

import { LoaderCircle, RotateCw, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { Field, FormMessage, FormSelect } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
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
import { Textarea } from '@/components/ui/textarea';
import { idle, type ActionState } from '@/lib/action-state';
import type { WhatsappTemplate } from '@/lib/messaging';
import {
  assignConversation,
  markConversationRead,
  recordWhatsappConsent,
  replyInConversation,
  retryMessage,
  type TemplateChoice,
} from '@/lib/messaging-actions';
import { TemplateFields, templateReady } from './template-fields';

/** Keeps the open conversation fresh (every 15 s while the tab is visible) and marks it read. */
export function InboxLive({ conversationId, unread }: { conversationId?: string; unread: number }) {
  const router = useRouter();
  useEffect(() => {
    if (conversationId && unread > 0) {
      void markConversationRead(conversationId).then(() => router.refresh());
    }
  }, [conversationId, unread, router]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 15_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

/**
 * Writes in a conversation: free text inside the 24-hour window, otherwise an approved template
 * (which also needs the contact's recorded opt-in).
 */
export function Composer({
  conversationId,
  windowOpen,
  optedIn,
  templates,
  suggestions,
}: {
  conversationId: string;
  windowOpen: boolean;
  optedIn: boolean;
  templates: WhatsappTemplate[];
  suggestions: string[];
}) {
  const [mode, setMode] = useState<'text' | 'template'>(windowOpen ? 'text' : 'template');
  const [text, setText] = useState('');
  const [template, setTemplate] = useState<TemplateChoice | null>(null);
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  const useTemplate = mode === 'template' || !windowOpen;
  const blockedByOptIn = useTemplate && !windowOpen && !optedIn;
  const ready = useTemplate ? templateReady(template) && !blockedByOptIn : text.trim() !== '';

  const send = () =>
    startTransition(async () => {
      const result = await replyInConversation(
        conversationId,
        useTemplate && template ? { template } : { text: text.trim() },
      );
      setState(result);
      if (result.ok) {
        setText('');
        setTemplate(null);
      }
    });

  return (
    <div className="flex flex-col gap-3 border-t p-4">
      {useTemplate ? (
        <>
          {blockedByOptIn ? (
            <p className="rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
              The 24-hour window is closed and this contact has no recorded opt-in. Record how they agreed to
              receive WhatsApp messages before sending a template.
            </p>
          ) : !windowOpen ? (
            <p className="text-sm text-muted-foreground">
              More than 24 hours since the customer last wrote: WhatsApp only allows an approved template.
            </p>
          ) : null}
          <TemplateFields
            idPrefix={`reply-${conversationId}`}
            templates={templates}
            value={template}
            onChange={setTemplate}
            suggestions={suggestions}
          />
        </>
      ) : (
        <Field label="Message" htmlFor="reply-text">
          <Textarea
            id="reply-text"
            rows={3}
            maxLength={4096}
            value={text}
            placeholder="Write a reply"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ready && !pending) send();
            }}
          />
        </Field>
      )}
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {windowOpen ? (
          <Button variant="ghost" size="sm" onClick={() => setMode(mode === 'text' ? 'template' : 'text')}>
            {mode === 'text' ? 'Use a template' : 'Write free text'}
          </Button>
        ) : (
          <span />
        )}
        <Button disabled={!ready || pending} onClick={send}>
          {pending ? (
            <LoaderCircle className="animate-spin" data-icon="inline-start" />
          ) : (
            <Send data-icon="inline-start" />
          )}
          Send
        </Button>
      </div>
    </div>
  );
}

/** Sends a failed message again; the API checks consent, the window and the template again. */
export function RetryButton({ messageId }: { messageId: string }) {
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => startTransition(async () => setState(await retryMessage(messageId)))}
      >
        {pending ? (
          <LoaderCircle className="animate-spin" data-icon="inline-start" />
        ) : (
          <RotateCw data-icon="inline-start" />
        )}
        Send again
      </Button>
      {state.ok === false ? <span className="text-xs text-destructive">{state.message}</span> : null}
    </span>
  );
}

/** Assigns the conversation to a team member (needs whatsapp.assign). */
export function AssignControl({
  conversationId,
  current,
  members,
}: {
  conversationId: string;
  current: string | null;
  members: { id: string; name: string }[];
}) {
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <FormSelect
        id={`assign-${conversationId}`}
        name="assignedToId"
        value={current ?? 'none'}
        disabled={pending}
        className="w-52"
        onValueChange={(value) =>
          startTransition(async () =>
            setState(await assignConversation(conversationId, value === 'none' ? null : value)),
          )
        }
        options={[
          { value: 'none', label: 'Unassigned' },
          ...members.map((m) => ({ value: m.id, label: m.name })),
        ]}
      />
      {state.ok === false ? <span className="text-xs text-destructive">{state.message}</span> : null}
    </div>
  );
}

/** Records an opt-in (with how it was given) or an opt-out for the contact's WhatsApp number. */
export function ConsentDialog({
  contact,
  status,
  leadId,
  customerId,
}: {
  contact: string;
  status: 'opted_in' | 'opted_out';
  leadId: string | null;
  customerId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  const optIn = status === 'opted_in';
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setState(idle);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant={optIn ? 'outline' : 'ghost'}>
          {optIn ? 'Record opt-in' : 'Record opt-out'}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{optIn ? 'Record WhatsApp opt-in' : 'Record WhatsApp opt-out'}</DialogTitle>
          <DialogDescription>
            {optIn
              ? 'Only record an opt-in the customer actually gave (form, call, message). WhatsApp requires it before business-initiated messages.'
              : 'Nothing more is sent to this number until they opt in again.'}
          </DialogDescription>
        </DialogHeader>
        <Field
          label={optIn ? 'How and when they agreed' : 'Reason'}
          htmlFor="consent-note"
          required={optIn}
          hint={optIn ? 'For example: "Agreed on a phone call on 28 Nov"' : 'Optional'}
          error={state.fieldErrors?.note}
        >
          <Textarea
            id="consent-note"
            rows={2}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <FormMessage state={state} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{state.ok ? 'Close' : 'Cancel'}</Button>
          </DialogClose>
          {state.ok ? null : (
            <Button
              disabled={pending || (optIn && note.trim().length < 3)}
              onClick={() =>
                startTransition(async () =>
                  setState(await recordWhatsappConsent({ contact, status, note, leadId, customerId })),
                )
              }
            >
              {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
              Record
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
