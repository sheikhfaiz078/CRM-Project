import {
  CalendarClock,
  ChartColumn,
  Contact,
  FileClock,
  FileText,
  LayoutDashboard,
  MessageCircle,
  Package,
  QrCode,
  Receipt,
  Settings,
  Target,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Build phase that delivers this module; items without a phase are available now. */
  phase?: number;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Overview',
    items: [{ title: 'Dashboard', href: '/', icon: LayoutDashboard }],
  },
  {
    title: 'Sales',
    items: [
      { title: 'QR Campaigns', href: '/qr-campaigns', icon: QrCode, phase: 4 },
      { title: 'Leads', href: '/leads', icon: Target, phase: 5 },
      { title: 'Follow-ups', href: '/follow-ups', icon: CalendarClock, phase: 6 },
      { title: 'Customers', href: '/customers', icon: Contact, phase: 8 },
      { title: 'Products', href: '/products', icon: Package, phase: 7 },
    ],
  },
  {
    title: 'Billing',
    items: [
      { title: 'Quotations', href: '/quotations', icon: FileText, phase: 9 },
      { title: 'Proforma Invoices', href: '/proforma-invoices', icon: FileClock, phase: 10 },
      { title: 'Tax Invoices', href: '/tax-invoices', icon: Receipt, phase: 10 },
      { title: 'Payments', href: '/payments', icon: Wallet, phase: 10 },
    ],
  },
  {
    title: 'Engage & Analyse',
    items: [
      { title: 'WhatsApp', href: '/whatsapp', icon: MessageCircle, phase: 11 },
      { title: 'Reports', href: '/reports', icon: ChartColumn, phase: 13 },
    ],
  },
  {
    title: 'Administration',
    items: [{ title: 'Settings', href: '/settings', icon: Settings, phase: 3 }],
  },
];

export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_SECTIONS.flatMap((section) => section.items).find((item) =>
    item.href === '/' ? pathname === '/' : pathname.startsWith(item.href),
  );
}
