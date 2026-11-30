import type { Metadata } from 'next';
import { CircleAlert, CircleCheck, Info, MessageCircle, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/crm/page-header';
import {
  BankForm,
  CompanyForm,
  DocumentSettingsForm,
  LogoForm,
} from '@/components/settings/company-settings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import type { CompanySettings, ReadinessCheck } from '@/lib/billing';
import { loadReference } from '@/lib/billing-data';
import { can, getSession } from '@/lib/session-data';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        title="Company settings"
        description="GST registration, documents and branding."
        actions={
          <Button asChild variant="outline">
            <Link href="/settings/messaging">
              <MessageCircle data-icon="inline-start" />
              WhatsApp and e-mail set-up
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<Skeleton className="h-[40rem] w-full" />}>
        <Settings />
      </Suspense>
    </div>
  );
}

const ICONS = {
  ok: <CircleCheck className="size-4 text-success" aria-hidden />,
  missing: <CircleAlert className="size-4 text-destructive" aria-hidden />,
  warning: <TriangleAlert className="size-4 text-warning" aria-hidden />,
  info: <Info className="size-4 text-muted-foreground" aria-hidden />,
};
const STATUS_TEXT = { ok: 'Done', missing: 'Required', warning: 'Check', info: 'Note' };

async function Settings() {
  const session = await getSession();
  if (!can(session, 'settings.read')) {
    return <p className="text-sm text-muted-foreground">You do not have access to company settings.</p>;
  }
  const [settings, readiness, reference] = await Promise.all([
    api<CompanySettings>('/settings/company'),
    api<{ ready: boolean; checks: ReadinessCheck[] }>('/settings/gst-readiness'),
    loadReference(),
  ]);
  const canEdit = can(session, 'settings.update');
  return (
    <div className="flex flex-col gap-6">
      <Card id="gst" className="scroll-mt-20">
        <CardHeader>
          <CardTitle>GST invoicing checklist</CardTitle>
          <CardDescription>
            {readiness.ready
              ? 'The required details for tax invoices are in place. Have a GST practitioner review your set-up before going live.'
              : 'Complete the required items before issuing tax invoices.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y rounded-lg border">
            {readiness.checks.map((check) => (
              <li key={check.key} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <span className="mt-0.5">{ICONS[check.status]}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{check.label}</div>
                  <div className="text-muted-foreground">{check.message}</div>
                </div>
                <span className="text-xs text-muted-foreground">{STATUS_TEXT[check.status]}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <CompanyForm settings={settings} reference={reference} canEdit={canEdit} />
        <LogoForm logoFileId={settings.logoFileId} canEdit={canEdit} />
      </div>
      <BankForm settings={settings} canEdit={canEdit} />
      <DocumentSettingsForm settings={settings} canEdit={canEdit} />
    </div>
  );
}
