'use client';

import { BellRing, LoaderCircle } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Field, FormMessage } from '@/components/crm/form';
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
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { TemplateFields, templateReady } from '@/components/whatsapp/template-fields';
import { idle, type ActionState } from '@/lib/action-state';
import type { WhatsappTemplate } from '@/lib/messaging';
import {
  loadTemplates,
  reminderSuggestion,
  sendReminder,
  type TemplateChoice,
} from '@/lib/messaging-actions';

/**
 * Sends a payment reminder for an issued invoice: a branded e-mail with the invoice attached, or a
 * WhatsApp message (the PDF with a caption inside the 24-hour window, otherwise an approved
 * template whose values are suggested from the invoice).
 */
export function ReminderDialog({
  invoiceId,
  balance,
  defaultEmail,
  defaultPhone,
  canEmail,
  canWhatsapp,
}: {
  invoiceId: string;
  balance: string;
  defaultEmail: string | null;
  defaultPhone: string | null;
  canEmail: boolean;
  canWhatsapp: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<'email' | 'whatsapp'>(canEmail ? 'email' : 'whatsapp');
  const [to, setTo] = useState(defaultEmail ?? '');
  const [cc, setCc] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [caption, setCaption] = useState('');
  const [templates, setTemplates] = useState<WhatsappTemplate[] | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [template, setTemplate] = useState<TemplateChoice | null>(null);
  const [needsTemplate, setNeedsTemplate] = useState(false);
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();

  const prepareWhatsapp = () =>
    startTransition(async () => {
      if (templates) return;
      const [list, suggestion] = await Promise.all([loadTemplates('any'), reminderSuggestion(invoiceId)]);
      setTemplates(list);
      setSuggestions(suggestion?.parameters ?? []);
      if (suggestion) setCaption((current) => current || suggestion.caption);
    });

  const send = () =>
    startTransition(async () => {
      const result =
        channel === 'email'
          ? await sendReminder(invoiceId, { channel: 'email', to, cc, message: note })
          : await sendReminder(invoiceId, {
              channel: 'whatsapp',
              phone,
              message: caption,
              template: needsTemplate && template ? template : undefined,
            });
      setState(result);
      if (result.code === 'OUTSIDE_SERVICE_WINDOW' || result.code === 'OPT_IN_REQUIRED')
        setNeedsTemplate(true);
    });

  const ready = channel === 'email' ? true : !needsTemplate || templateReady(template);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setState(idle);
          if (channel === 'whatsapp') prepareWhatsapp();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <BellRing data-icon="inline-start" />
          Payment reminder
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send a payment reminder</DialogTitle>
          <DialogDescription>
            Balance due {balance}. The reminder is logged on this invoice with its delivery status. Opted-out
            contacts are never messaged.
          </DialogDescription>
        </DialogHeader>
        <Tabs
          value={channel}
          onValueChange={(value) => {
            setChannel(value as 'email' | 'whatsapp');
            setState(idle);
            if (value === 'whatsapp') prepareWhatsapp();
          }}
        >
          <TabsList>
            {canEmail ? <TabsTrigger value="email">E-mail</TabsTrigger> : null}
            {canWhatsapp ? <TabsTrigger value="whatsapp">WhatsApp</TabsTrigger> : null}
          </TabsList>
          <TabsContent value="email" className="flex flex-col gap-3 pt-2">
            <Field
              label="To"
              htmlFor="reminder-to"
              hint="Separate several addresses with commas"
              error={state.fieldErrors?.to}
            >
              <Input id="reminder-to" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Cc" htmlFor="reminder-cc" error={state.fieldErrors?.cc}>
              <Input id="reminder-cc" value={cc} onChange={(e) => setCc(e.target.value)} />
            </Field>
            <Field
              label="Personal note"
              htmlFor="reminder-note"
              hint="Optional; shown above the balance and bank details"
            >
              <Textarea
                id="reminder-note"
                rows={3}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
          </TabsContent>
          <TabsContent value="whatsapp" className="flex flex-col gap-3 pt-2">
            <Field
              label="Other number"
              htmlFor="reminder-phone"
              hint={`Optional; otherwise ${defaultPhone ?? "the customer's WhatsApp number"}`}
              error={state.fieldErrors?.phone}
            >
              <Input
                id="reminder-phone"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </Field>
            {needsTemplate ? (
              <div className="flex flex-col gap-3 rounded-lg border p-3">
                <p className="text-sm text-muted-foreground">
                  Outside 24 hours after the customer&apos;s last message, WhatsApp allows only an approved
                  template, sent to contacts who opted in. The values below are suggested from the invoice.
                </p>
                {templates === null ? (
                  <p className="text-sm text-muted-foreground">Loading templates</p>
                ) : (
                  <TemplateFields
                    idPrefix="reminder"
                    templates={templates}
                    value={template}
                    onChange={setTemplate}
                    suggestions={suggestions}
                  />
                )}
              </div>
            ) : (
              <Field label="Caption" htmlFor="reminder-caption" hint="Sent with the invoice PDF">
                <Textarea
                  id="reminder-caption"
                  rows={3}
                  maxLength={1000}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                />
              </Field>
            )}
          </TabsContent>
        </Tabs>
        <FormMessage state={state} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{state.ok ? 'Close' : 'Cancel'}</Button>
          </DialogClose>
          {state.ok ? null : (
            <Button disabled={pending || !ready} onClick={send}>
              {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
              Send reminder
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
