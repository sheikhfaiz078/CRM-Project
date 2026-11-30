import {
  ArrowLeftRight,
  Bell,
  Building2,
  CalendarClock,
  ChartColumn,
  Contact,
  FileClock,
  FileText,
  FolderTree,
  Inbox,
  IndianRupee,
  LayoutDashboard,
  ListChecks,
  Mail,
  MailCheck,
  MessageCircle,
  MessagesSquare,
  Package,
  Percent,
  QrCode,
  Receipt,
  Settings2,
  ShieldCheck,
  Target,
  UserCog,
  UserRoundPlus,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  /** Path, optionally with a filter query (/leads?source=qr) or a section anchor (#gst). */
  href: string;
  icon: LucideIcon;
  /** Not built yet: shown so the menu is complete, but not clickable. The text explains why. */
  soon?: string;
}

export interface NavSection {
  /** Omitted for the top group (Dashboard). */
  title?: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  { items: [{ title: 'Dashboard', href: '/', icon: LayoutDashboard }] },
  {
    title: 'Sales & CRM',
    items: [
      { title: 'Leads', href: '/leads', icon: Target },
      { title: 'All Enquiries', href: '/leads?source=qr', icon: Inbox },
      { title: 'QR Campaigns', href: '/qr-campaigns', icon: QrCode },
      { title: 'Lead Assignment', href: '/leads?status=new', icon: UserRoundPlus },
      { title: 'Lead Transfer', href: '/lead-transfers', icon: ArrowLeftRight },
      { title: 'Follow-ups', href: '/follow-ups', icon: CalendarClock },
      { title: 'Customers', href: '/customers', icon: Contact },
    ],
  },
  {
    title: 'Product Management',
    items: [
      { title: 'Product Catalogue', href: '/products', icon: Package },
      { title: 'Categories', href: '/products/categories', icon: FolderTree },
      { title: 'Product Specifications', href: '/products/attributes', icon: ListChecks },
      { title: 'Product Pricing', href: '/product-pricing', icon: IndianRupee },
    ],
  },
  {
    title: 'Sales Documents',
    items: [
      { title: 'Quotations', href: '/quotations', icon: FileText },
      { title: 'Proforma Invoices', href: '/proforma-invoices', icon: FileClock },
      { title: 'Tax Invoices', href: '/tax-invoices', icon: Receipt },
      { title: 'Payments', href: '/payments', icon: Wallet },
    ],
  },
  {
    title: 'Communication',
    items: [
      { title: 'WhatsApp Inbox', href: '/whatsapp', icon: MessageCircle },
      { title: 'Email History', href: '/emails', icon: Mail },
      {
        title: 'Notifications',
        href: '/notifications',
        icon: Bell,
        soon: 'Open notifications from the bell at the top; a full history page is coming',
      },
    ],
  },
  {
    title: 'Management',
    items: [
      { title: 'Sales Executives', href: '/executives', icon: UsersRound },
      {
        title: 'Reports & Analytics',
        href: '/reports',
        icon: ChartColumn,
        soon: 'Report screens are coming',
      },
      { title: 'User Management', href: '/users', icon: UserCog },
      { title: 'Roles & Permissions', href: '/roles', icon: ShieldCheck },
    ],
  },
  {
    title: 'Settings',
    items: [
      { title: 'Company Profile', href: '/settings', icon: Building2 },
      { title: 'GST Settings', href: '/settings#gst', icon: Percent },
      { title: 'WhatsApp Settings', href: '/settings/messaging', icon: MessagesSquare },
      { title: 'Email Settings', href: '/settings/messaging#email', icon: MailCheck },
      { title: 'System Settings', href: '/system-settings', icon: Settings2, soon: 'Coming later' },
    ],
  },
];

function parse(href: string) {
  const url = new URL(href, 'http://crm.invalid');
  return { path: url.pathname, query: [...url.searchParams.entries()], anchor: url.hash !== '' };
}

/**
 * The menu item for the current page: the most specific match of path and filter (so
 * /leads?source=qr is "All Enquiries", /leads/123 is "Leads"). Anchored items never win over
 * the page itself.
 */
export function findNavItem(pathname: string, search?: URLSearchParams | null): NavItem | undefined {
  let best: { item: NavItem; score: number } | undefined;
  for (const item of NAV_SECTIONS.flatMap((section) => section.items)) {
    if (item.soon) continue;
    const target = parse(item.href);
    const pathMatches =
      target.path === '/'
        ? pathname === '/'
        : pathname === target.path || pathname.startsWith(`${target.path}/`);
    if (!pathMatches) continue;
    if (!target.query.every(([key, value]) => search?.get(key) === value)) continue;
    const score = target.path.length * 10 + target.query.length * 5 - (target.anchor ? 1 : 0);
    if (!best || score > best.score) best = { item, score };
  }
  return best?.item;
}
