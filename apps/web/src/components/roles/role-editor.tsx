'use client';

import { Lock, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ActionDialog, type FormAction } from '@/components/crm/action-dialog';
import { Field, FormMessage, SubmitButton, useActionForm } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { PermissionInfo, RoleDetail } from '@/lib/types';

type Scope = 'none' | 'own' | 'team' | 'org';

const COLUMNS: { scope: Scope; label: string; hint: string }[] = [
  { scope: 'none', label: 'No access', hint: 'Not allowed' },
  { scope: 'own', label: 'Own', hint: 'Only their own records' },
  { scope: 'team', label: 'Team', hint: 'Their own and their team' },
  { scope: 'org', label: 'Organisation', hint: 'Everything in the organisation' },
];

const MODULE_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  settings: 'Settings',
  users: 'Users and roles',
  leads: 'Leads',
  follow_ups: 'Follow-ups',
  qr: 'QR campaigns',
  customers: 'Customers',
  products: 'Products and pricing',
  quotations: 'Quotations',
  billing: 'Invoices and payments',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  reports: 'Reports',
  audit: 'Audit log',
};

const label = (module: string) =>
  MODULE_LABELS[module] ?? module.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/**
 * The permission matrix of one role: per permission, no access or the scope it applies to. Scoped
 * permissions (leads, quotations...) can be limited to own or team records; others are on or off.
 */
export function RoleEditor({
  action,
  role,
  permissions,
  readOnly,
}: {
  action: FormAction;
  role?: RoleDetail;
  permissions: PermissionInfo[];
  readOnly: boolean;
}) {
  const [state, onSubmit, pending] = useActionForm(action);
  const errors = state.fieldErrors ?? {};
  const initial = useMemo(
    () => new Map((role?.permissions ?? []).map((grant) => [grant.permissionKey, grant.scope as Scope])),
    [role],
  );
  const [chosen, setChosen] = useState<Map<string, Scope>>(initial);
  const groups = useMemo(() => {
    const byModule = new Map<string, PermissionInfo[]>();
    for (const permission of permissions) {
      byModule.set(permission.module, [...(byModule.get(permission.module) ?? []), permission]);
    }
    return [...byModule.entries()];
  }, [permissions]);
  const count = [...chosen.values()].filter((scope) => scope !== 'none').length;
  const setModule = (items: PermissionInfo[], scope: Scope) =>
    setChosen((current) => {
      const next = new Map(current);
      for (const item of items) {
        const allowed = scope === 'none' || item.scopes.includes(scope as 'own' | 'team' | 'org');
        // "Organisation" for an on/off permission means "on".
        next.set(item.key, allowed ? scope : 'org');
      }
      return next;
    });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Role</CardTitle>
          {readOnly ? (
            <CardDescription className="flex items-center gap-2">
              <Lock className="size-4" aria-hidden />
              {role?.key === 'admin'
                ? 'The Administrator (Super Admin) role always has every permission, so nobody can lock themselves out.'
                : 'You can view this role. Changing roles needs the role management permission.'}
            </CardDescription>
          ) : (
            <CardDescription>{count} permissions selected.</CardDescription>
          )}
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="name" required error={errors.name}>
            <Input
              id="name"
              name="name"
              required
              maxLength={100}
              defaultValue={role?.name}
              readOnly={readOnly}
            />
          </Field>
          <Field label="Description" htmlFor="description" error={errors.description}>
            <Textarea
              id="description"
              name="description"
              maxLength={300}
              rows={2}
              defaultValue={role?.description ?? ''}
              readOnly={readOnly}
            />
          </Field>
        </CardContent>
      </Card>

      {groups.map(([module, items]) => (
        <Card key={module} className="gap-0 py-0">
          <CardHeader className="flex flex-wrap items-center justify-between gap-2 border-b py-4">
            <CardTitle className="font-bold">{label(module)}</CardTitle>
            {readOnly ? null : (
              <div
                className="flex flex-wrap gap-1"
                role="group"
                aria-label={`Set all ${label(module)} permissions`}
              >
                {COLUMNS.map((column) => (
                  <Button
                    key={column.scope}
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setModule(items, column.scope)}
                  >
                    All {column.label.toLowerCase()}
                  </Button>
                ))}
              </div>
            )}
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Permission
                  </th>
                  {COLUMNS.map((column) => (
                    <th
                      key={column.scope}
                      scope="col"
                      className="px-2 py-2 text-center font-medium"
                      title={column.hint}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((permission) => {
                  const current = chosen.get(permission.key) ?? 'none';
                  return (
                    <tr key={permission.key} className="border-b last:border-b-0">
                      <th scope="row" className="px-4 py-2 text-left font-normal">
                        <div>{permission.description}</div>
                        <div className="text-xs text-muted-foreground">{permission.key}</div>
                      </th>
                      {COLUMNS.map((column) => {
                        const allowed =
                          column.scope === 'none' ||
                          permission.scopes.includes(column.scope as 'own' | 'team' | 'org');
                        const id = `perm-${permission.key}-${column.scope}`;
                        return (
                          <td key={column.scope} className="px-2 py-2 text-center">
                            {allowed ? (
                              <>
                                <label htmlFor={id} className="sr-only">
                                  {`${permission.description}: ${column.label}`}
                                </label>
                                <input
                                  id={id}
                                  type="radio"
                                  name={`perm.${permission.key}`}
                                  value={column.scope}
                                  checked={current === column.scope}
                                  disabled={readOnly}
                                  onChange={() =>
                                    setChosen((map) => new Map(map).set(permission.key, column.scope))
                                  }
                                  className="size-4 accent-brand"
                                />
                              </>
                            ) : (
                              <span className="sr-only">Not available</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ))}

      {readOnly ? null : (
        <>
          <FormMessage state={state} />
          <div className="flex flex-wrap gap-2">
            <SubmitButton pending={pending}>{role ? 'Save role' : 'Create role'}</SubmitButton>
            <Button asChild variant="ghost">
              <Link href="/roles">Cancel</Link>
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

/** Delete a custom role nobody holds (kept outside the role form so its submit stays separate). */
export function DeleteRole({ role, remove }: { role: RoleDetail; remove: FormAction }) {
  return (
    <ActionDialog
      title={`Delete ${role.name}?`}
      description="Only roles nobody holds can be deleted. The change is kept in the permissions history."
      action={remove}
      submitLabel="Delete role"
      destructive
      trigger={
        <Button type="button" variant="outline">
          <Trash2 data-icon="inline-start" />
          Delete role
        </Button>
      }
    />
  );
}
