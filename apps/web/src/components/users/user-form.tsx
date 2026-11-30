'use client';

import { KeyRound, MailPlus, Power, PowerOff } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { ActionDialog } from '@/components/crm/action-dialog';
import { Field, FormMessage, FormSelect, SubmitButton, useActionForm } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { idle, type ActionState } from '@/lib/action-state';
import type { UserDetail } from '@/lib/types';
import { USER_TYPES } from '@/lib/user-text';

type FormAction = (previous: ActionState, form: FormData) => Promise<ActionState>;

export interface RoleOption {
  id: string;
  key: string;
  name: string;
  description: string | null;
}

/** Invite a person or edit a member: access (roles, manager) and staff profile. */
export function UserForm({
  action,
  user,
  roles,
  managers,
  canGiveAdmin,
  personEditable,
  submitLabel,
  cancelHref,
}: {
  action: FormAction;
  user?: UserDetail;
  roles: RoleOption[];
  managers: { value: string; label: string }[];
  /** Only administrators may give or take the Administrator role. */
  canGiveAdmin: boolean;
  /** Name and mobile can be edited (the person belongs to this organisation alone). */
  personEditable: boolean;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, onSubmit, pending] = useActionForm(action);
  const errors = state.fieldErrors ?? {};
  const held = new Set(user?.roles.map((role) => role.id) ?? []);
  const creating = !user;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Person</CardTitle>
          <CardDescription>
            {creating
              ? 'They receive an e-mail from Amazon Cognito with a temporary password and sign in with their e-mail address.'
              : personEditable
                ? 'Name and mobile number are shared with any other organisation this person joins.'
                : 'This person also belongs to another organisation, so they change their name and mobile themselves.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {creating || personEditable ? (
            <Field label="Full name" htmlFor="name" required error={errors.name}>
              <Input id="name" name="name" required maxLength={120} defaultValue={user?.name} />
            </Field>
          ) : (
            <Field label="Full name" htmlFor="name-readonly">
              <Input id="name-readonly" value={user.name} readOnly />
            </Field>
          )}
          <Field label="E-mail address" htmlFor="email" required={creating} error={errors.email}>
            <Input
              id="email"
              name={creating ? 'email' : undefined}
              type="email"
              required={creating}
              readOnly={!creating}
              maxLength={254}
              defaultValue={user?.email}
            />
          </Field>
          {creating || personEditable ? (
            <Field
              label="Mobile number"
              htmlFor="mobile"
              error={errors.mobile}
              hint="Needed by some sign-in setups; 10 digits or with country code"
            >
              <Input id="mobile" name="mobile" type="tel" maxLength={20} defaultValue={user?.mobile ?? ''} />
            </Field>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Access</CardTitle>
          <CardDescription>
            Roles decide what they can see and do. Scope (own, team or organisation) is set on each role.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-2">
          <fieldset
            className="flex flex-col gap-2"
            aria-describedby={errors.roleIds ? 'roles-error' : undefined}
          >
            <legend className="mb-1 text-sm font-medium">
              Roles <span className="text-destructive">*</span>
            </legend>
            {roles.map((role) => {
              const locked = role.key === 'admin' && !canGiveAdmin;
              return (
                <div key={role.id} className="flex items-start gap-2 rounded-lg border px-3 py-2">
                  <Checkbox
                    id={`role-${role.id}`}
                    name="roleIds"
                    value={role.id}
                    defaultChecked={held.has(role.id) || (creating && role.key === 'sales_executive')}
                    disabled={locked}
                  />
                  <Label
                    htmlFor={`role-${role.id}`}
                    className="flex flex-col items-start gap-0.5 font-normal"
                  >
                    <span className="font-medium">
                      {role.name}
                      {USER_TYPES[role.key] && USER_TYPES[role.key] !== role.name
                        ? ` (${USER_TYPES[role.key]})`
                        : ''}
                    </span>
                    {role.description ? (
                      <span className="text-xs text-muted-foreground">{role.description}</span>
                    ) : null}
                    {locked ? (
                      <span className="text-xs text-muted-foreground">
                        Only an administrator can give this role
                      </span>
                    ) : null}
                  </Label>
                </div>
              );
            })}
            {errors.roleIds ? (
              <p id="roles-error" className="text-sm text-destructive">
                {errors.roleIds}
              </p>
            ) : null}
          </fieldset>
          <div className="flex flex-col gap-4">
            <Field label="Reports to" htmlFor="managerUserId" error={errors.managerUserId}>
              <FormSelect
                id="managerUserId"
                name="managerUserId"
                defaultValue={user?.manager?.id ?? 'none'}
                options={[
                  { value: 'none', label: 'Nobody' },
                  ...managers.filter((m) => m.value !== user?.id),
                ]}
              />
            </Field>
            <p className="text-sm text-muted-foreground">
              A manager with team scope sees the leads, follow-ups and quotations of everyone who reports to
              them.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-bold">Staff profile</CardTitle>
          <CardDescription>
            Employee ID, mobile and joining date are visible only to managers and to the person.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Employee ID" htmlFor="employeeId" error={errors.employeeId}>
            <Input
              id="employeeId"
              name="employeeId"
              maxLength={40}
              className="uppercase"
              defaultValue={user?.employeeId ?? ''}
            />
          </Field>
          <Field label="Designation" htmlFor="designation" error={errors.designation}>
            <Input
              id="designation"
              name="designation"
              maxLength={100}
              defaultValue={user?.designation ?? ''}
            />
          </Field>
          <Field label="Department" htmlFor="department" error={errors.department}>
            <Input id="department" name="department" maxLength={100} defaultValue={user?.department ?? ''} />
          </Field>
          <Field
            label="Territory"
            htmlFor="territory"
            error={errors.territory}
            hint="Regions or cities, e.g. Pune, Nashik"
            className="sm:col-span-2"
          >
            <Input id="territory" name="territory" maxLength={200} defaultValue={user?.territory ?? ''} />
          </Field>
          <Field label="Joining date" htmlFor="joiningDate" error={errors.joiningDate}>
            <Input id="joiningDate" name="joiningDate" type="date" defaultValue={user?.joiningDate ?? ''} />
          </Field>
        </CardContent>
      </Card>

      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
        <Button asChild variant="ghost">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}

/** Remove or restore access, resend the invitation, or have Cognito send a password reset. */
export function AccountActions({
  user,
  setStatus,
  resend,
  reset,
}: {
  user: UserDetail;
  setStatus: () => Promise<ActionState>;
  resend: () => Promise<ActionState>;
  reset: () => Promise<ActionState>;
}) {
  const [result, setResult] = useState<ActionState>(idle);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<ActionState>) => start(async () => setResult(await work()));

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {user.accountStatus === 'invited' ? (
          <Button variant="outline" disabled={pending} onClick={() => run(resend)}>
            <MailPlus data-icon="inline-start" />
            Resend invitation
          </Button>
        ) : (
          <Button variant="outline" disabled={pending} onClick={() => run(reset)}>
            <KeyRound data-icon="inline-start" />
            Send password reset
          </Button>
        )}
        <ActionDialog
          title={
            user.status === 'active' ? `Remove access for ${user.name}?` : `Restore access for ${user.name}?`
          }
          description={
            user.status === 'active'
              ? 'They can no longer sign in to this organisation. Their leads, quotations and history stay; reassign open leads from Lead Transfer.'
              : 'They can sign in to this organisation again with their existing roles.'
          }
          action={setStatus}
          submitLabel={user.status === 'active' ? 'Remove access' : 'Restore access'}
          destructive={user.status === 'active'}
          trigger={
            <Button variant="outline">
              {user.status === 'active' ? (
                <PowerOff data-icon="inline-start" />
              ) : (
                <Power data-icon="inline-start" />
              )}
              {user.status === 'active' ? 'Deactivate' : 'Activate'}
            </Button>
          }
        />
      </div>
      <div className="max-w-md text-right" aria-live="polite">
        <FormMessage state={result} />
      </div>
    </div>
  );
}
