'use client';

import { KeyRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ActionButton } from '@/components/billing/document-actions';
import { Field, FormMessage, SubmitButton, useActionForm } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { WhatsappAccount } from '@/lib/messaging';
import {
  disconnectWhatsapp,
  saveWhatsappAccount,
  syncWhatsappTemplates,
  verifyWhatsappAccount,
} from '@/lib/messaging-actions';

/** A random verify token for Meta's webhook handshake (generated in the browser, sent once). */
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Connects the WhatsApp Business number. The access token and app secret go to the CRM server once,
 * are stored encrypted and are never shown again (the form is always empty).
 */
export function WhatsappAccountForm({ account }: { account: WhatsappAccount | null }) {
  const [editing, setEditing] = useState(!account);
  const [verifyToken, setVerifyToken] = useState('');
  const [state, onSubmit, pending] = useActionForm(saveWhatsappAccount);
  const errors = state.fieldErrors ?? {};
  if (!editing) {
    return (
      <div className="flex flex-wrap gap-2">
        <ActionButton run={verifyWhatsappAccount}>Check connection</ActionButton>
        <ActionButton run={syncWhatsappTemplates}>Download templates</ActionButton>
        <Button variant="outline" onClick={() => setEditing(true)}>
          <KeyRound data-icon="inline-start" />
          Replace credentials
        </Button>
        <ActionButton
          variant="ghost"
          run={disconnectWhatsapp}
          confirm={{
            title: 'Disconnect WhatsApp?',
            description:
              'The stored token and secret are deleted, and so are all conversations and message history of this number. This cannot be undone.',
            action: 'Disconnect and delete history',
          }}
        >
          Disconnect
        </ActionButton>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} autoComplete="off" className="grid gap-4 sm:grid-cols-2">
      <Field
        label="WhatsApp Business Account ID"
        htmlFor="wabaId"
        required
        error={errors.wabaId}
        hint="Meta Business Suite: WhatsApp Manager, account settings"
      >
        <Input id="wabaId" name="wabaId" inputMode="numeric" required defaultValue={account?.wabaId ?? ''} />
      </Field>
      <Field
        label="Phone number ID"
        htmlFor="phoneNumberId"
        required
        error={errors.phoneNumberId}
        hint="Meta app: WhatsApp, API Setup (not the phone number itself)"
      >
        <Input
          id="phoneNumberId"
          name="phoneNumberId"
          inputMode="numeric"
          required
          defaultValue={account?.phoneNumberId ?? ''}
        />
      </Field>
      <Field
        label="Display number"
        htmlFor="displayPhone"
        error={errors.displayPhone}
        hint="Optional; Meta fills it in when you check the connection"
      >
        <Input
          id="displayPhone"
          name="displayPhone"
          maxLength={20}
          defaultValue={account?.displayPhone ?? ''}
        />
      </Field>
      <Field
        label="Permanent access token"
        htmlFor="accessToken"
        required
        error={errors.accessToken}
        hint="System user token with whatsapp_business_messaging and whatsapp_business_management"
      >
        <Input
          id="accessToken"
          name="accessToken"
          type="password"
          autoComplete="off"
          required
          minLength={20}
        />
      </Field>
      <Field
        label="App secret"
        htmlFor="appSecret"
        required
        error={errors.appSecret}
        hint="Meta app: App settings, Basic. Used to check webhook signatures"
      >
        <Input id="appSecret" name="appSecret" type="password" autoComplete="off" required minLength={16} />
      </Field>
      <Field
        label="Webhook verify token"
        htmlFor="webhookVerifyToken"
        required
        error={errors.webhookVerifyToken}
        hint="Any random text of 16+ characters; enter the same value in Meta's webhook settings"
      >
        <div className="flex gap-2">
          <Input
            id="webhookVerifyToken"
            name="webhookVerifyToken"
            autoComplete="off"
            required
            minLength={16}
            value={verifyToken}
            onChange={(e) => setVerifyToken(e.target.value)}
          />
          <Button type="button" variant="outline" onClick={() => setVerifyToken(randomToken())}>
            Generate
          </Button>
        </div>
      </Field>
      <div className="flex flex-col gap-3 sm:col-span-2">
        <p className="text-sm text-muted-foreground">
          The token and secret are encrypted before they are stored and are never shown again, not even to
          administrators. Copy the verify token now if you need it for Meta.
        </p>
        <FormMessage state={state} />
        <div className="flex gap-2">
          <SubmitButton pending={pending}>Save and connect</SubmitButton>
          {account ? (
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  );
}

export function SettingsCard({
  id,
  title,
  description,
  children,
}: {
  /** Anchor for links from the menu (for example #email). */
  id?: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}
