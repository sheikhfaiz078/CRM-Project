import type { Metadata } from 'next';
import { Building2 } from 'lucide-react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { cookieOptions, ORG_COOKIE, REFRESH_MAX_AGE } from '@/lib/session';

export const metadata: Metadata = { title: 'Choose organisation' };

interface Me {
  name: string;
  organizations: { id: string; name: string; roles: { name: string }[] }[];
}

async function chooseOrganization(formData: FormData) {
  'use server';
  const id = String(formData.get('organizationId') ?? '');
  const me = await api<Me>('/auth/me');
  if (!me.organizations.some((org) => org.id === id)) {
    redirect('/select-organization');
  }
  (await cookies()).set(ORG_COOKIE, id, { ...cookieOptions, maxAge: REFRESH_MAX_AGE });
  redirect('/');
}

export default function SelectOrganizationPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Choose an organisation</CardTitle>
          <CardDescription>You are a member of more than one organisation.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<Skeleton className="h-24 w-full" />}>
            <Organizations />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

async function Organizations() {
  const me = await api<Me>('/auth/me');
  if (me.organizations.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">You are not an active member of any organisation yet.</p>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {me.organizations.map((org) => (
        <li key={org.id}>
          <form action={chooseOrganization}>
            <input type="hidden" name="organizationId" value={org.id} />
            <Button type="submit" variant="outline" className="h-auto w-full justify-start py-3">
              <Building2 data-icon="inline-start" />
              <span className="flex flex-col items-start">
                <span className="font-medium">{org.name}</span>
                <span className="text-xs text-muted-foreground">
                  {org.roles.map((r) => r.name).join(', ')}
                </span>
              </span>
            </Button>
          </form>
        </li>
      ))}
    </ul>
  );
}
