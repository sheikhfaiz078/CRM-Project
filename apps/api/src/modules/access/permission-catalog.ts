import type { PermissionScope } from '@crm/db';

/**
 * The permission catalogue. Every API endpoint requires one of these keys (or is explicitly
 * public / member-only). Scoped permissions can be granted for the caller's own records, their
 * team (direct and indirect reports) or the whole organisation.
 *
 * The catalogue is synchronised into the `permissions` table when the API starts.
 */
export const PERMISSION_CATALOG = [
  // Administration
  { key: 'settings.read', module: 'settings', scoped: false, description: 'View company settings' },
  {
    key: 'settings.update',
    module: 'settings',
    scoped: false,
    description: 'Change company, GST, bank and numbering settings',
  },
  { key: 'user.read', module: 'users', scoped: false, description: 'View users of the organisation' },
  {
    key: 'user.manage',
    module: 'users',
    scoped: false,
    description: 'Invite users, change their roles, manager and status',
  },
  { key: 'role.read', module: 'roles', scoped: false, description: 'View roles and permissions' },
  { key: 'role.manage', module: 'roles', scoped: false, description: 'Create, edit and delete roles' },
  { key: 'audit.read', module: 'audit', scoped: false, description: 'View the audit log' },
  { key: 'dashboard.read', module: 'dashboard', scoped: true, description: 'View dashboard figures' },

  // Sales
  { key: 'lead.read', module: 'leads', scoped: true, description: 'View leads' },
  { key: 'lead.create', module: 'leads', scoped: false, description: 'Create leads' },
  { key: 'lead.update', module: 'leads', scoped: true, description: 'Edit leads, change status, add notes' },
  { key: 'lead.delete', module: 'leads', scoped: false, description: 'Delete leads' },
  { key: 'lead.assign', module: 'leads', scoped: true, description: 'Assign unassigned leads' },
  { key: 'lead.transfer', module: 'leads', scoped: true, description: 'Transfer leads between executives' },
  {
    key: 'lead.export',
    module: 'leads',
    scoped: false,
    description: 'Export leads (within your lead.read scope) as CSV',
  },
  {
    key: 'lead.receive',
    module: 'leads',
    scoped: false,
    description: 'Can be assigned leads (round-robin pool)',
  },
  { key: 'follow_up.read', module: 'follow_ups', scoped: true, description: 'View follow-ups' },
  {
    key: 'follow_up.manage',
    module: 'follow_ups',
    scoped: true,
    description: 'Schedule, complete and reschedule follow-ups',
  },
  { key: 'qr.read', module: 'qr', scoped: false, description: 'View QR campaigns, codes and submissions' },
  { key: 'qr.manage', module: 'qr', scoped: false, description: 'Create and edit QR campaigns and codes' },
  { key: 'customer.read', module: 'customers', scoped: false, description: 'View customers' },
  { key: 'customer.create', module: 'customers', scoped: false, description: 'Create customers' },
  {
    key: 'customer.update',
    module: 'customers',
    scoped: false,
    description: 'Edit customers, contacts and addresses',
  },
  { key: 'customer.delete', module: 'customers', scoped: false, description: 'Delete customers' },
  { key: 'customer.export', module: 'customers', scoped: false, description: 'Export customer data (CSV)' },
  { key: 'product.read', module: 'products', scoped: false, description: 'View products and specifications' },
  {
    key: 'product.manage',
    module: 'products',
    scoped: false,
    description: 'Create and edit products, categories and specifications',
  },
  { key: 'product.cost.read', module: 'products', scoped: false, description: 'See product purchase prices' },
  {
    key: 'pricing.manage',
    module: 'products',
    scoped: false,
    description: 'Set price limits and pricing rules (customer, category, quantity, promotions)',
  },
  { key: 'quotation.read', module: 'quotations', scoped: true, description: 'View quotations' },
  {
    key: 'quotation.manage',
    module: 'quotations',
    scoped: true,
    description: 'Create, edit, send and revise quotations',
  },
  {
    key: 'quotation.discount_approve',
    module: 'quotations',
    scoped: false,
    description: 'Quote below the minimum or above the maximum selling price',
  },

  // Billing
  { key: 'proforma.read', module: 'billing', scoped: false, description: 'View proforma invoices' },
  {
    key: 'proforma.manage',
    module: 'billing',
    scoped: false,
    description: 'Create, issue and cancel proforma invoices',
  },
  { key: 'invoice.read', module: 'billing', scoped: false, description: 'View GST tax invoices' },
  {
    key: 'invoice.manage',
    module: 'billing',
    scoped: false,
    description: 'Create and edit draft tax invoices',
  },
  {
    key: 'invoice.issue',
    module: 'billing',
    scoped: false,
    description: 'Issue tax invoices (assigns the invoice number)',
  },
  { key: 'invoice.cancel', module: 'billing', scoped: false, description: 'Cancel issued tax invoices' },
  { key: 'payment.read', module: 'billing', scoped: false, description: 'View payments and receipts' },
  { key: 'payment.record', module: 'billing', scoped: false, description: 'Record payments' },
  { key: 'payment.void', module: 'billing', scoped: false, description: 'Void recorded payments' },

  // Communication
  {
    key: 'whatsapp.read',
    module: 'whatsapp',
    scoped: true,
    description: 'View WhatsApp conversations (own: assigned to me; team: my team)',
  },
  {
    key: 'whatsapp.send',
    module: 'whatsapp',
    scoped: true,
    description: 'Send WhatsApp messages to leads and customers in scope',
  },
  {
    key: 'whatsapp.assign',
    module: 'whatsapp',
    scoped: true,
    description: 'Assign WhatsApp conversations and link them to leads and customers',
  },
  {
    key: 'whatsapp.configure',
    module: 'whatsapp',
    scoped: false,
    description: 'Connect and configure the WhatsApp Business account',
  },
  { key: 'email.read', module: 'email', scoped: false, description: 'View sent e-mail logs' },
  { key: 'email.send', module: 'email', scoped: false, description: 'Send e-mails' },
  {
    key: 'consent.manage',
    module: 'consent',
    scoped: false,
    description: 'Record WhatsApp / e-mail opt-in and opt-out',
  },

  // Reports
  { key: 'report.read', module: 'reports', scoped: true, description: 'View sales and activity reports' },
  {
    key: 'report.financial',
    module: 'reports',
    scoped: false,
    description: 'View financial and GST reports',
  },
  { key: 'report.export', module: 'reports', scoped: false, description: 'Export reports as CSV' },
] as const satisfies readonly {
  key: string;
  module: string;
  scoped: boolean;
  description: string;
}[];

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]['key'];

const BY_KEY = new Map<string, (typeof PERMISSION_CATALOG)[number]>(
  PERMISSION_CATALOG.map((p) => [p.key, p]),
);

export function isPermissionKey(key: string): key is PermissionKey {
  return BY_KEY.has(key);
}

export function allowedScopes(key: PermissionKey): PermissionScope[] {
  return BY_KEY.get(key)?.scoped ? ['own', 'team', 'org'] : ['org'];
}

const SCOPE_RANK: Record<PermissionScope, number> = { own: 1, team: 2, org: 3 };

/** The wider of two scopes (used when a member holds several roles). */
export function widestScope(a: PermissionScope | undefined, b: PermissionScope): PermissionScope {
  return a && SCOPE_RANK[a] >= SCOPE_RANK[b] ? a : b;
}

export function mergePermissions(
  grants: Iterable<{ permissionKey: string; scope: PermissionScope }>,
): Map<PermissionKey, PermissionScope> {
  const result = new Map<PermissionKey, PermissionScope>();
  for (const grant of grants) {
    if (isPermissionKey(grant.permissionKey)) {
      result.set(grant.permissionKey, widestScope(result.get(grant.permissionKey), grant.scope));
    }
  }
  return result;
}
