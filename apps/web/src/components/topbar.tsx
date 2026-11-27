'use client';

import { Search } from 'lucide-react';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage } from '@/components/ui/breadcrumb';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { findNavItem } from '@/lib/navigation';

interface TopbarProps {
  /** Server-rendered slots (they read the session), streamed in behind Suspense boundaries. */
  notifications: ReactNode;
  account: ReactNode;
}

export function Topbar({ notifications, account }: TopbarProps) {
  const pathname = usePathname();
  const title = findNavItem(pathname)?.title ?? 'Page';

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-5" />
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbPage>{title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="ml-auto flex items-center gap-1.5">
        <form action="/leads" method="get" role="search" className="relative hidden md:block">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            name="q"
            placeholder="Search leads by name, number, phone…"
            aria-label="Search leads"
            className="h-9 w-72 pl-8"
          />
        </form>
        {notifications}
        <ThemeToggle />
        {account}
      </div>
    </header>
  );
}
