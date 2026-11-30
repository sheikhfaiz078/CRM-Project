import type { Metadata } from 'next';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import { SettingsCard, WhatsappAccountForm } from '@/components/settings/messaging-settings';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { EmailProviderStatus, WhatsappAccount, WhatsappTemplate } from '@/lib/messaging';
import { can, getSession } from '@/lib/session-data';

export const metadata: Metadata = { title: 'Messaging set-up' };

export default function MessagingSettingsPage() {
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        back={{ href: '/settings', label: 'Settings' }}
        title="Messaging set-up"
        description="Your WhatsApp Business number (Meta Cloud API) and e-mail sending (Amazon SES). Step-by-step guide: docs/platform/MESSAGING_SETUP.md."
      />
      <Suspense fallback={<Skeleton className="h-[40rem] w-full" />}>
        <Messaging />
      </Suspense>
    </div>
  );
}

function Check({ ok, warn, children }: { ok: boolean; warn?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? (
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
      ) : warn ? (
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      ) : (
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
      )}
      <span>{children}</span>
    </li>
  );
}

const CONNECTION_LABELS: Record<WhatsappAccount['connectionStatus'], string> = {
  not_verified: 'Not checked yet',
  connected: 'Connected',
  error: 'Connection problem',
};

async function Messaging() {
  const session = await getSession();
  const timeZone = session.organization.timezone;
  const canConfigure = can(session, 'whatsapp.configure');
  const account = can(session, 'whatsapp.read')
    ? await api<WhatsappAccount | null>('/whatsapp/account')
    : null;
  const templates = account ? await api<WhatsappTemplate[]>('/whatsapp/templates') : [];
  const email = can(session, 'settings.read') ? await api<EmailProviderStatus>('/emails/status') : null;

  return (
    <div className="flex flex-col gap-6">
      <SettingsCard
        title="WhatsApp Business (Meta Cloud API)"
        description="Messages go through Meta's official Cloud API from your own WhatsApp Business number. Meta charges for template messages according to its current pricing for your country."
      >
        {account ? (
          <>
            <ul className="flex flex-col gap-2">
              <Check ok={account.connectionStatus === 'connected'}>
                {CONNECTION_LABELS[account.connectionStatus]}
                {account.displayPhone ? ` for ${account.displayPhone}` : ''}
                {account.lastCheckedAt ? `, checked ${formatDateTime(account.lastCheckedAt, timeZone)}` : ''}
                {account.lastError ? (
                  <span className="block text-destructive">{account.lastError}</span>
                ) : null}
              </Check>
              <Check ok={account.metaVerifiedStatus === 'VERIFIED'} warn>
                Number verification reported by Meta: {account.metaVerifiedStatus ?? 'not reported yet'}
              </Check>
              <Check ok={templates.some((t) => t.status === 'approved')} warn>
                {templates.filter((t) => t.status === 'approved').length} approved template
                {templates.filter((t) => t.status === 'approved').length === 1 ? '' : 's'} (needed to write to
                customers outside the 24-hour window)
              </Check>
            </ul>
            <div className="rounded-md bg-muted px-3 py-2 text-sm">
              <p className="font-medium">Webhook for Meta (App dashboard, WhatsApp, Configuration)</p>
              <p className="font-mono text-xs break-all">
                {account.webhookUrl ?? `https://<your API address>${account.webhookPath}`}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Use the verify token you saved and subscribe to the &quot;messages&quot; field.
                {account.webhookUrl ? '' : ' Set PUBLIC_API_URL on the API to show the full address here.'}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              WABA {account.wabaId} · phone number ID {account.phoneNumberId}. The access token and app secret
              are stored encrypted and never shown.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Not connected. You need a Meta app with the WhatsApp product, a verified business number and a
            permanent system-user token.
          </p>
        )}
        {canConfigure ? (
          <WhatsappAccountForm account={account} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Only administrators can change the WhatsApp connection.
          </p>
        )}
      </SettingsCard>

      {account ? (
        <SettingsCard
          title="Message templates"
          description="Created and approved in Meta's WhatsApp Manager, then downloaded here. The CRM fills in the values each template needs."
        >
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">No templates downloaded yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Template</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Values</TableHead>
                  <TableHead>Usable</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {templates.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>
                      <span className="font-medium">{t.name}</span>
                      <span className="ml-1 text-xs text-muted-foreground">{t.language}</span>
                      <span className="block max-w-96 truncate text-xs text-muted-foreground">
                        {t.bodyText}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm capitalize">{t.category}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          t.status === 'approved'
                            ? 'secondary'
                            : t.status === 'rejected'
                              ? 'destructive'
                              : 'outline'
                        }
                      >
                        {t.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {t.parameters.length ? t.parameters.map((p) => `{{${p}}}`).join(' ') : 'None'}
                      {t.header === 'DOCUMENT' ? (
                        <span className="block text-xs text-muted-foreground">PDF header</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {t.sendable
                        ? 'Yes'
                        : t.unsupportedReason
                          ? `No: ${t.unsupportedReason}`
                          : 'After approval'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SettingsCard>
      ) : null}

      {email ? (
        <SettingsCard
          id="email"
          title="E-mail (Amazon SES)"
          description="Quotations, invoices and reminders are sent from your verified domain. Amazon SES charges per e-mail sent."
        >
          {email.configured ? (
            <ul className="flex flex-col gap-2">
              <Check ok>
                Sending as {email.fromName ? `${email.fromName} ` : ''}&lt;{email.fromAddress}&gt; from{' '}
                {email.region}
              </Check>
              {email.error ? (
                <Check ok={false}>Amazon SES could not be asked about the set-up: {email.error}</Check>
              ) : null}
              {email.identity ? (
                <>
                  <Check ok={email.identity.verifiedForSending}>
                    {email.identity.type === 'DOMAIN' ? 'Domain' : 'Address'} {email.identity.name}:{' '}
                    {email.identity.verifiedForSending
                      ? 'verified for sending'
                      : `not verified (${email.identity.verificationStatus ?? 'unknown'})`}
                  </Check>
                  <Check ok={email.identity.dkimStatus === 'SUCCESS'}>
                    DKIM signing: {email.identity.dkimStatus ?? 'not set up'}
                  </Check>
                  {email.identity.dkimStatus !== 'SUCCESS' && email.identity.dkimRecords.length ? (
                    <li className="rounded-md bg-muted px-3 py-2 text-xs">
                      <p className="mb-1 font-medium">Add these CNAME records at your DNS provider:</p>
                      {email.identity.dkimRecords.map((r) => (
                        <p key={r.name} className="font-mono break-all">
                          {r.name} CNAME {r.value}
                        </p>
                      ))}
                    </li>
                  ) : null}
                </>
              ) : null}
              {email.account ? (
                <>
                  <Check ok={email.account.productionAccess} warn>
                    {email.account.productionAccess
                      ? 'Production access: e-mails can go to any address'
                      : 'SES sandbox: e-mails only reach verified addresses. Request production access in the SES console before going live.'}
                  </Check>
                  <Check ok={email.account.sendingEnabled}>
                    Sending {email.account.sendingEnabled ? 'enabled' : 'paused by AWS'};{' '}
                    {email.account.sentLast24Hours ?? 0} of {email.account.max24HourSend ?? '?'} e-mails in
                    the last 24 hours
                  </Check>
                </>
              ) : null}
              <Check ok={Boolean(email.configurationSet) && email.eventsTopicConfigured} warn>
                Delivery tracking (bounces, complaints, deliveries):{' '}
                {email.configurationSet && email.eventsTopicConfigured
                  ? `configuration set ${email.configurationSet}, events to ${email.eventsWebhook.url ?? email.eventsWebhook.path}`
                  : 'not set up. Without it, e-mails show as sent but never as delivered or bounced.'}
              </Check>
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Not configured: the API has no verified sender (EMAIL_FROM_ADDRESS). E-mail buttons answer
              &quot;not configured&quot; until it is set up. Follow the guide in
              docs/platform/MESSAGING_SETUP.md; creating the SES identity is a billable AWS change and needs
              your approval.
            </p>
          )}
        </SettingsCard>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Sent messages and their delivery status:{' '}
        <Link href="/whatsapp/messages" className="text-primary hover:underline">
          WhatsApp message log
        </Link>{' '}
        and{' '}
        <Link href="/emails" className="text-primary hover:underline">
          e-mail log
        </Link>
        .
      </p>
    </div>
  );
}
