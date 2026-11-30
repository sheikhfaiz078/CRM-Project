'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { BrandLogo } from '@/components/brand-logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { findNavItem } from '@/lib/navigation';

interface TopbarProps {
  /** Server-rendered slots (they read the session), streamed in behind Suspense boundaries. */
  notifications: ReactNode;
  account: ReactNode;
  quickActions: ReactNode;
  organization: ReactNode;
}

/** Reads the URL, so it renders behind a Suspense boundary. */
function PageTitle() {
  const pathname = usePathname();
  const search = useSearchParams();
  return (
    <BreadcrumbPage className="font-semibold whitespace-nowrap">
      {findNavItem(pathname, search)?.title ?? 'Page'}
    </BreadcrumbPage>
  );
}

export function Topbar({ notifications, account, quickActions, organization }: TopbarProps) {
  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-2 border-b bg-card px-3 shadow-xs md:px-5">
      <SidebarTrigger className="-ml-1" />
      {/* The sidebar (and its logo) is hidden on phones, so the logo sits here instead. */}
      <Link href="/" className="md:hidden" aria-label="Avon Fitness: dashboard">
        <BrandLogo on="theme" className="h-7" />
      </Link>
      <Separator orientation="vertical" className="mr-1 hidden data-[orientation=vertical]:h-5 md:block" />
      <Breadcrumb className="hidden md:block">
        <BreadcrumbList>
          <BreadcrumbItem>
            <Suspense fallback={<BreadcrumbPage>Avon Fitness CRM</BreadcrumbPage>}>
              <PageTitle />
            </Suspense>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <form action="/leads" method="get" role="search" className="relative hidden lg:block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            name="q"
            placeholder="Search leads by name, number or phone"
            aria-label="Search leads"
            className="h-9 w-56 rounded-full bg-muted pl-9 xl:w-72"
          />
        </form>
        <Button asChild variant="ghost" size="icon" className="lg:hidden" aria-label="Search leads">
          <Link href="/leads">
            <Search className="size-4" />
          </Link>
        </Button>
        {quickActions}
        {organization}
        {notifications}
        <ThemeToggle />
        {account}
      </div>
    </header>
  );
}
