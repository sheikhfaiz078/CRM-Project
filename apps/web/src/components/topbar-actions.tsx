import {
  Building2,
  ChevronDown,
  FileClock,
  FileText,
  Package,
  Plus,
  QrCode,
  Receipt,
  Target,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { can, getSession } from '@/lib/session-data';

const QUICK_ACTIONS: { label: string; href: string; icon: LucideIcon; permission: string }[] = [
  { label: 'New lead', href: '/leads/new', icon: Target, permission: 'lead.create' },
  { label: 'New QR campaign', href: '/qr-campaigns/new', icon: QrCode, permission: 'qr.manage' },
  { label: 'New quotation', href: '/quotations/new', icon: FileText, permission: 'quotation.manage' },
  {
    label: 'New proforma invoice',
    href: '/proforma-invoices/new',
    icon: FileClock,
    permission: 'proforma.manage',
  },
  { label: 'New tax invoice', href: '/tax-invoices/new', icon: Receipt, permission: 'invoice.manage' },
  { label: 'New product', href: '/products/new', icon: Package, permission: 'product.manage' },
];

/** "New" menu with the records this member may create (server component; reads the session). */
export async function QuickActions() {
  const session = await getSession();
  const actions = QUICK_ACTIONS.filter((action) => can(session, action.permission));
  if (actions.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="h-9 rounded-full px-3 font-semibold sm:px-4" aria-label="Quick actions">
          <Plus className="size-4" />
          <span className="hidden sm:inline">New</span>
          <ChevronDown className="hidden size-3.5 opacity-80 sm:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs font-bold tracking-widest text-muted-foreground uppercase">
          Quick actions
        </DropdownMenuLabel>
        {actions.map(({ label, href, icon: Icon }) => (
          <DropdownMenuItem key={href} asChild>
            <Link href={href}>
              <Icon className="size-4 text-brand" />
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The organisation being worked in, with a link to switch (server component; reads the session). */
export async function CurrentOrganization() {
  const session = await getSession();
  return (
    <Link
      href="/select-organization"
      title="Switch organisation"
      className="hidden max-w-56 items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm font-medium hover:bg-muted xl:flex"
    >
      <Building2 className="size-4 shrink-0 text-brand" aria-hidden />
      <span className="truncate">{session.organization.name}</span>
    </Link>
  );
}
