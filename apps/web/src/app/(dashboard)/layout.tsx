import { Bell } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { AccountMenu } from '@/components/account-menu';
import { AppSidebar } from '@/components/app-sidebar';
import { NotificationsMenu } from '@/components/notifications-menu';
import { Topbar } from '@/components/topbar';
import { CurrentOrganization, QuickActions } from '@/components/topbar-actions';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <AppSidebar />
      {/* min-w-0 lets the content column shrink, so wide tables scroll inside their card. */}
      <SidebarInset className="min-w-0">
        <Topbar
          quickActions={
            <Suspense fallback={<Skeleton className="h-9 w-20 rounded-full" />}>
              <QuickActions />
            </Suspense>
          }
          organization={
            <Suspense fallback={null}>
              <CurrentOrganization />
            </Suspense>
          }
          notifications={
            <Suspense fallback={<Bell className="mx-2 size-4 text-muted-foreground" aria-hidden />}>
              <NotificationsMenu />
            </Suspense>
          }
          account={
            <Suspense fallback={<Skeleton className="size-8 rounded-full" />}>
              <AccountMenu />
            </Suspense>
          }
        />
        <main className="flex-1 p-4 md:p-6 lg:p-8">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
