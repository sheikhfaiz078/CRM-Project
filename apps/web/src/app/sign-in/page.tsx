import type { Metadata } from 'next';
import { LogIn, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Suspense } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BrandLogo } from '@/components/brand-logo';
import { Skeleton } from '@/components/ui/skeleton';
import { getAuthConfig, safeNext } from '@/lib/auth-config';
import { BRAND } from '@/lib/brand';

export const metadata: Metadata = { title: 'Sign in' };

const REASONS: Record<string, { title: string; text: string; tone: 'info' | 'error' }> = {
  expired: { title: 'Your session ended', text: 'Please sign in again to continue.', tone: 'info' },
  signed_out: { title: 'Signed out', text: 'You have been signed out securely.', tone: 'info' },
  ACCOUNT_NOT_LINKED: {
    title: 'No CRM account for this sign-in',
    text: 'Your sign-in worked, but no one has invited this e-mail address to the CRM yet. Ask your administrator for an invitation.',
    tone: 'error',
  },
  ACCOUNT_DISABLED: {
    title: 'Account disabled',
    text: 'Your CRM account has been disabled. Contact your administrator.',
    tone: 'error',
  },
  NOT_A_MEMBER: {
    title: 'No access',
    text: 'You are not an active member of this organisation.',
    tone: 'error',
  },
  EMAIL_NOT_VERIFIED: {
    title: 'E-mail not verified',
    text: 'Verify your e-mail address, then sign in again.',
    tone: 'error',
  },
  failed: { title: 'Sign-in did not complete', text: 'Please try again.', tone: 'error' },
};

export default function SignInPage({ searchParams }: PageProps<'/sign-in'>) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="gap-3">
          <BrandLogo on="theme" priority className="h-14" />
          <p className="brand-kicker">{BRAND.subtitle}</p>
          <CardTitle className="title-display text-2xl">Sign in to {BRAND.shortName} CRM</CardTitle>
          <CardDescription>
            Leads, customers, quotations, GST invoices and WhatsApp for your team.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<Skeleton className="h-9 w-full" />}>
            <SignInContent searchParams={searchParams} />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

async function SignInContent({ searchParams }: { searchParams: PageProps<'/sign-in'>['searchParams'] }) {
  const params = await searchParams;
  const reasonKey = typeof params.reason === 'string' ? params.reason : undefined;
  const next = safeNext(typeof params.next === 'string' ? params.next : undefined);
  const reason = reasonKey ? REASONS[reasonKey] : undefined;
  const config = await getAuthConfig();

  if (!config) {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>The CRM service is not reachable</AlertTitle>
        <AlertDescription>Check that the API is running, then reload this page.</AlertDescription>
      </Alert>
    );
  }
  if (!config.configured) {
    return (
      <Alert>
        <TriangleAlert />
        <AlertTitle>Sign-in is not set up for this environment</AlertTitle>
        <AlertDescription>
          The CRM signs people in with Amazon Cognito, and this server has no sign-in settings.
          {config.missing?.length
            ? ` Missing in the API settings (.env): ${config.missing.join(', ')}.`
            : ''}{' '}
          If you are on a test copy of the CRM, open the main address instead.
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {reason ? (
        <Alert variant={reason.tone === 'error' ? 'destructive' : 'default'}>
          <AlertTitle>{reason.title}</AlertTitle>
          <AlertDescription>{reason.text}</AlertDescription>
        </Alert>
      ) : null}
      <Button asChild size="lg" className="w-full">
        <a href={`/auth/login?next=${encodeURIComponent(next)}`}>
          <LogIn data-icon="inline-start" />
          Sign in with your work account
        </a>
      </Button>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        You will sign in on the secure Amazon Cognito page. The CRM never sees your password.
      </p>
    </div>
  );
}
