'use client';

import { FileDown, LoaderCircle, Mail, MessageCircle } from 'lucide-react';
import { useState, useTransition, type ReactNode } from 'react';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { TemplateFields, templateReady } from '@/components/whatsapp/template-fields';
import { idle, type ActionState } from '@/lib/action-state';
import { emailDocument, whatsappDocument, type SendableDocument } from '@/lib/billing-actions';
import type { WhatsappTemplate } from '@/lib/messaging';
import { loadTemplates, type TemplateChoice } from '@/lib/messaging-actions';

type Run = () => Promise<ActionState>;

/** A button that runs a Server Action, optionally after a confirmation. */
export function ActionButton({
  run,
  children,
  variant = 'outline',
  confirm,
}: {
  run: Run;
  children: ReactNode;
  variant?: 'default' | 'outline' | 'ghost' | 'destructive' | 'secondary';
  confirm?: { title: string; description: string; action: string };
}) {
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const execute = () =>
    startTransition(async () => {
      const result = await run();
      setState(result);
      if (result.ok) setOpen(false);
    });

  if (!confirm) {
    return (
      <span className="inline-flex flex-col gap-1">
        <Button variant={variant} disabled={pending} onClick={execute}>
          {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
          {children}
        </Button>
        {state.ok === false ? <FormMessage state={state} /> : null}
      </span>
    );
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={variant}>{children}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{confirm.title}</DialogTitle>
          <DialogDescription>{confirm.description}</DialogDescription>
        </DialogHeader>
        {state.ok === false ? <FormMessage state={state} /> : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            variant={variant === 'destructive' ? 'destructive' : 'default'}
            disabled={pending}
            onClick={execute}
          >
            {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
            {confirm.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Asks for a reason (rejection, cancellation) before running the action. */
export function ReasonButton({
  label,
  title,
  description,
  minLength = 5,
  run,
  variant = 'outline',
  confirmLabel,
}: {
  label: ReactNode;
  title: string;
  description: string;
  minLength?: number;
  run: (reason: string) => Promise<ActionState>;
  variant?: 'outline' | 'ghost' | 'destructive';
  confirmLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={variant}>{label}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Field
          label="Reason"
          htmlFor="reason"
          required
          error={state.fieldErrors?.reason}
          hint={`At least ${minLength} characters`}
        >
          <Textarea
            id="reason"
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        {state.ok === false ? <FormMessage state={state} /> : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Back</Button>
          </DialogClose>
          <Button
            variant={variant === 'destructive' ? 'destructive' : 'default'}
            disabled={pending || reason.trim().length < minLength}
            onClick={() =>
              startTransition(async () => {
                const result = await run(reason.trim());
                setState(result);
                if (result.ok) {
                  setOpen(false);
                  setReason('');
                }
              })
            }
          >
            {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** View or download the PDF; tax invoices offer the three copies of GST rule 48. */
export function PdfMenu({ type, id, invoice }: { type: string; id: string; invoice?: boolean }) {
  const base = `/pdf/${type}/${id}`;
  if (!invoice) {
    return (
      <Button asChild variant="outline">
        <a href={base} target="_blank" rel="noreferrer">
          <FileDown data-icon="inline-start" />
          PDF
        </a>
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <FileDown data-icon="inline-start" />
          PDF
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Open</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <a href={`${base}?copy=original`} target="_blank" rel="noreferrer">
            Original for recipient
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={`${base}?copy=duplicate`} target="_blank" rel="noreferrer">
            Duplicate for transporter
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={`${base}?copy=triplicate`} target="_blank" rel="noreferrer">
            Triplicate for supplier
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href={`${base}?copy=original&download=1`}>Download original</a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** E-mail the document with its PDF attached. */
export function EmailDialog({
  documentType,
  documentId,
  defaultTo,
  label = 'E-mail',
}: {
  documentType: SendableDocument;
  documentId: string;
  defaultTo: string | null;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(defaultTo ?? '');
  const [cc, setCc] = useState('');
  const [message, setMessage] = useState('');
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setState(idle);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Mail data-icon="inline-start" />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send by e-mail</DialogTitle>
          <DialogDescription>
            The PDF is attached. The e-mail is logged and only shown as sent once Amazon SES accepts it.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Field
            label="To"
            htmlFor="email-to"
            hint="Separate several addresses with commas"
            error={state.fieldErrors?.to}
          >
            <Input
              id="email-to"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="customer@example.com"
            />
          </Field>
          <Field label="Cc" htmlFor="email-cc" error={state.fieldErrors?.cc}>
            <Input id="email-cc" value={cc} onChange={(e) => setCc(e.target.value)} />
          </Field>
          <Field label="Message" htmlFor="email-message" hint="Optional note above the document summary">
            <Textarea
              id="email-message"
              rows={4}
              maxLength={5000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>
          <FormMessage state={state} />
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{state.ok ? 'Close' : 'Cancel'}</Button>
          </DialogClose>
          {state.ok ? null : (
            <Button
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  setState(await emailDocument(documentType, documentId, { to, cc, message }));
                })
              }
            >
              {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
              Send e-mail
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Send the PDF on WhatsApp (document message, or an approved template outside the 24-hour window). */
export function WhatsappDialog({
  documentType,
  documentId,
  defaultPhone,
}: {
  documentType: SendableDocument;
  documentId: string;
  defaultPhone: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [caption, setCaption] = useState('');
  const [useTemplate, setUseTemplate] = useState(false);
  const [templates, setTemplates] = useState<WhatsappTemplate[] | null>(null);
  const [template, setTemplate] = useState<TemplateChoice | null>(null);
  const [state, setState] = useState<ActionState>(idle);
  const [pending, startTransition] = useTransition();

  const showTemplates = () =>
    startTransition(async () => {
      setUseTemplate(true);
      if (!templates) setTemplates(await loadTemplates('document'));
    });
  const send = () =>
    startTransition(async () => {
      const result = await whatsappDocument(documentType, documentId, {
        phone,
        caption,
        template: useTemplate && template ? template : undefined,
      });
      setState(result);
      if (!useTemplate && (result.code === 'OUTSIDE_SERVICE_WINDOW' || result.code === 'OPT_IN_REQUIRED')) {
        setUseTemplate(true);
        if (!templates) setTemplates(await loadTemplates('document'));
      }
    });
  const ready = !useTemplate || templateReady(template);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setState(idle);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <MessageCircle data-icon="inline-start" />
          WhatsApp
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send on WhatsApp</DialogTitle>
          <DialogDescription>
            The PDF goes to {defaultPhone ? defaultPhone : "the customer's WhatsApp number"} unless you enter
            another number. Contacts who opted out are never messaged.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Field
            label="Other number"
            htmlFor="wa-phone"
            hint="Optional, e.g. +91 98765 43210"
            error={state.fieldErrors?.phone}
          >
            <Input id="wa-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          {useTemplate ? (
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <p className="text-sm text-muted-foreground">
                Outside 24 hours after the customer&apos;s last message, WhatsApp only allows an approved
                template with a document header, sent to contacts who opted in. The PDF goes in the header.
              </p>
              {templates === null ? (
                <p className="text-sm text-muted-foreground">Loading templates</p>
              ) : (
                <TemplateFields
                  idPrefix="wa-doc"
                  templates={templates}
                  value={template}
                  onChange={setTemplate}
                  emptyHint="No approved template with a document header yet. Create one in Meta's WhatsApp Manager, then download templates in Settings, Messaging."
                />
              )}
            </div>
          ) : (
            <>
              <Field
                label="Caption"
                htmlFor="wa-caption"
                hint="Shown with the document inside the 24-hour window"
              >
                <Input
                  id="wa-caption"
                  maxLength={1000}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                />
              </Field>
              <Button variant="ghost" size="sm" className="self-start" onClick={showTemplates}>
                Use an approved template instead
              </Button>
            </>
          )}
          <FormMessage state={state} />
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{state.ok ? 'Close' : 'Cancel'}</Button>
          </DialogClose>
          {state.ok ? null : (
            <Button disabled={pending || !ready} onClick={send}>
              {pending ? <LoaderCircle className="animate-spin" data-icon="inline-start" /> : null}
              Send
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
