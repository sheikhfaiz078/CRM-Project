'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { BrandLogo } from '@/components/brand-logo';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar';
import { BRAND } from '@/lib/brand';
import { NAV_SECTIONS, findNavItem } from '@/lib/navigation';

/** Red bar on the left of the active item, red icon; other icons stay quiet grey. */
const ITEM_CLASS =
  'relative h-9 font-medium text-sidebar-foreground [&>svg]:text-sidebar-muted hover:[&>svg]:text-sidebar-accent-foreground ' +
  'data-[active=true]:font-semibold data-[active=true]:[&>svg]:text-sidebar-primary ' +
  "data-[active=true]:before:absolute data-[active=true]:before:inset-y-1.5 data-[active=true]:before:left-0 data-[active=true]:before:w-1 data-[active=true]:before:rounded-r-full data-[active=true]:before:bg-sidebar-primary data-[active=true]:before:content-['']";

/** The navigation itself; `activeHref` highlights the current module. */
function SidebarNav({ activeHref }: { activeHref?: string }) {
  return (
    <>
      {NAV_SECTIONS.map((section, index) => (
        <SidebarGroup key={section.title ?? index} className="py-1.5">
          {section.title ? (
            <SidebarGroupLabel className="text-xs font-bold tracking-widest text-sidebar-muted uppercase">
              {section.title}
            </SidebarGroupLabel>
          ) : null}
          <SidebarMenu>
            {section.items.map((item) => {
              const Icon = item.icon;
              if (item.soon) {
                // Not built yet: visible so the menu is complete, but not clickable.
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      disabled
                      aria-disabled="true"
                      title={`${item.title}: ${item.soon}`}
                      className={`${ITEM_CLASS} opacity-55`}
                    >
                      <Icon />
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge className="rounded-full border border-sidebar-border px-1.5 text-xs font-medium text-sidebar-muted">
                      Soon
                    </SidebarMenuBadge>
                  </SidebarMenuItem>
                );
              }
              return (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    asChild
                    isActive={activeHref === item.href}
                    tooltip={item.title}
                    className={ITEM_CLASS}
                  >
                    <Link href={item.href}>
                      <Icon />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </>
  );
}

/** Reads the URL, so it renders behind Suspense; the static fallback is the same menu without a highlight. */
function ActiveSidebarNav() {
  const pathname = usePathname();
  const search = useSearchParams();
  return <SidebarNav activeHref={findNavItem(pathname, search)?.href} />;
}

export function AppSidebar() {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border py-4 group-data-[collapsible=icon]:py-3">
        <Link
          href="/"
          className="flex flex-col gap-2 rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0"
          aria-label={`${BRAND.name}: dashboard`}
        >
          <span className="flex items-end gap-2.5">
            <BrandLogo on="dark" priority className="h-11 group-data-[collapsible=icon]:h-3.5" />
            <span className="title-display pb-0.5 text-base text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden">
              {BRAND.region}
            </span>
          </span>
          <span className="text-xs font-medium text-sidebar-muted uppercase group-data-[collapsible=icon]:hidden">
            {BRAND.subtitle}
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="gap-0 py-2">
        <Suspense fallback={<SidebarNav />}>
          <ActiveSidebarNav />
        </Suspense>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border group-data-[collapsible=icon]:hidden">
        <p className="px-2 text-xs text-sidebar-muted">{BRAND.name}</p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
