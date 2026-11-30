import type { PermissionScope } from '@crm/db';
import { PERMISSION_CATALOG, type PermissionKey } from './permission-catalog';

export interface DefaultRole {
  key: string;
  name: string;
  description: string;
  grants: Partial<Record<PermissionKey, PermissionScope>>;
}

// Administrators hold every permission except being part of the lead round-robin pool.
const everything = Object.fromEntries(
  PERMISSION_CATALOG.filter((p) => p.key !== 'lead.receive').map((p) => [p.key, 'org']),
) as Record<PermissionKey, PermissionScope>;

/**
 * Roles created for every new organisation (architecture section 5). Organisations can edit the
 * non-admin roles and add their own; the admin role always keeps every permission.
 */
export const DEFAULT_ROLES: DefaultRole[] = [
  {
    key: 'admin',
    name: 'Administrator',
    description: 'Full access, including users, roles, settings and integrations',
    grants: everything,
  },
  {
    key: 'company_admin',
    name: 'Company Admin',
    description:
      'Runs the company: users, settings and all business data; cannot change roles and permissions',
    grants: Object.fromEntries(Object.entries(everything).filter(([key]) => key !== 'role.manage')),
  },
  {
    key: 'sales_manager',
    name: 'Sales Manager',
    description: 'Manages a sales team: their leads, follow-ups, quotations and reports',
    grants: {
      'dashboard.read': 'team',
      'user.read': 'org',
      'role.read': 'org',
      'lead.read': 'team',
      'lead.create': 'org',
      'lead.update': 'team',
      'lead.assign': 'team',
      'lead.transfer': 'team',
      'lead.export': 'org',
      'lead.receive': 'org',
      'follow_up.read': 'team',
      'follow_up.manage': 'team',
      'qr.read': 'org',
      'qr.manage': 'org',
      'customer.read': 'org',
      'customer.create': 'org',
      'customer.update': 'org',
      'customer.export': 'org',
      'product.read': 'org',
      'quotation.read': 'team',
      'quotation.manage': 'team',
      'quotation.discount_approve': 'org',
      'pricing.manage': 'org',
      'proforma.read': 'org',
      'invoice.read': 'org',
      'payment.read': 'org',
      'whatsapp.read': 'team',
      'whatsapp.send': 'team',
      'whatsapp.assign': 'team',
      'email.read': 'org',
      'email.send': 'org',
      'consent.manage': 'org',
      'report.read': 'team',
      'report.export': 'org',
    },
  },
  {
    key: 'sales_executive',
    name: 'Sales Executive',
    description: 'Works on their own leads, follow-ups and quotations',
    grants: {
      'dashboard.read': 'own',
      'user.read': 'org',
      'lead.read': 'own',
      'lead.create': 'org',
      'lead.update': 'own',
      'lead.receive': 'org',
      'follow_up.read': 'own',
      'follow_up.manage': 'own',
      'qr.read': 'org',
      'customer.read': 'org',
      'customer.create': 'org',
      'customer.update': 'org',
      'product.read': 'org',
      'quotation.read': 'own',
      'quotation.manage': 'own',
      'whatsapp.read': 'own',
      'whatsapp.send': 'own',
      'email.send': 'org',
      'consent.manage': 'org',
      'report.read': 'own',
    },
  },
  {
    key: 'accounts',
    name: 'Accounts',
    description: 'Proforma and tax invoices, payments and financial reports',
    grants: {
      'dashboard.read': 'org',
      'settings.read': 'org',
      'user.read': 'org',
      'customer.read': 'org',
      'customer.create': 'org',
      'customer.update': 'org',
      'customer.export': 'org',
      'product.read': 'org',
      'product.cost.read': 'org',
      'quotation.read': 'org',
      'proforma.read': 'org',
      'proforma.manage': 'org',
      'invoice.read': 'org',
      'invoice.manage': 'org',
      'invoice.issue': 'org',
      'invoice.cancel': 'org',
      'payment.read': 'org',
      'payment.record': 'org',
      'payment.void': 'org',
      'whatsapp.read': 'own',
      'whatsapp.send': 'org',
      'email.read': 'org',
      'email.send': 'org',
      'report.read': 'org',
      'report.financial': 'org',
      'report.export': 'org',
    },
  },
];
