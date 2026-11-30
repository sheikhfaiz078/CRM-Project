'use client';

import { CircleOff, MapPinPlus, Pencil, Power, Trash2, UserPlus } from 'lucide-react';
import { ActionDialog } from '@/components/crm/action-dialog';
import { Field, FormSelect } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ActionState } from '@/lib/action-state';
import { INDIAN_STATES } from '@/lib/format';
import type { CustomerAddress, CustomerContact } from '@/lib/types';

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

const STATE_OPTIONS = INDIAN_STATES.map((state) => ({
  value: state.code,
  label: `${state.code} ${state.name}`,
}));

export function StatusDialog({ action, active, name }: { action: Action; active: boolean; name: string }) {
  return active ? (
    <ActionDialog
      title={`Deactivate ${name}?`}
      description="The customer stays on record with all leads, quotations, invoices and payments. No new quotations or invoices can be started until the customer is reactivated."
      action={action}
      submitLabel="Deactivate"
      destructive
      trigger={
        <Button variant="outline">
          <CircleOff data-icon="inline-start" />
          Deactivate
        </Button>
      }
    />
  ) : (
    <ActionDialog
      title={`Reactivate ${name}?`}
      description="The customer can be used for new quotations and invoices again."
      action={action}
      submitLabel="Reactivate"
      trigger={
        <Button variant="outline">
          <Power data-icon="inline-start" />
          Reactivate
        </Button>
      }
    />
  );
}

export function ContactDialog({ action, contact }: { action: Action; contact?: CustomerContact }) {
  return (
    <ActionDialog
      title={contact ? 'Edit contact' : 'Add contact'}
      action={action}
      submitLabel={contact ? 'Save contact' : 'Add contact'}
      trigger={
        contact ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${contact.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            <UserPlus data-icon="inline-start" />
            Add contact
          </Button>
        )
      }
    >
      {(state) => (
        <>
          <Field label="Name" htmlFor="contact-name" required error={state.fieldErrors?.name}>
            <Input id="contact-name" name="name" required maxLength={120} defaultValue={contact?.name} />
          </Field>
          <Field label="Designation" htmlFor="contact-designation" error={state.fieldErrors?.designation}>
            <Input
              id="contact-designation"
              name="designation"
              maxLength={100}
              defaultValue={contact?.designation ?? ''}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Mobile" htmlFor="contact-mobile" error={state.fieldErrors?.mobile}>
              <Input
                id="contact-mobile"
                name="mobile"
                type="tel"
                maxLength={20}
                defaultValue={contact?.mobileE164 ?? ''}
              />
            </Field>
            <Field label="E-mail" htmlFor="contact-email" error={state.fieldErrors?.email}>
              <Input
                id="contact-email"
                name="email"
                type="email"
                maxLength={254}
                defaultValue={contact?.email ?? ''}
              />
            </Field>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="contact-primary" name="isPrimary" defaultChecked={contact?.isPrimary ?? false} />
            <Label htmlFor="contact-primary" className="font-normal">
              Primary contact
            </Label>
          </div>
        </>
      )}
    </ActionDialog>
  );
}

export function AddressDialog({ action, address }: { action: Action; address?: CustomerAddress }) {
  return (
    <ActionDialog
      title={address ? 'Edit address' : 'Add address'}
      action={action}
      submitLabel={address ? 'Save address' : 'Add address'}
      trigger={
        address ? (
          <Button variant="ghost" size="icon-sm" aria-label="Edit address">
            <Pencil />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            <MapPinPlus data-icon="inline-start" />
            Add address
          </Button>
        )
      }
    >
      {(state) => (
        <>
          <Field label="Type" htmlFor="address-type" required>
            <FormSelect
              id="address-type"
              name="type"
              defaultValue={address?.type ?? 'billing'}
              options={[
                { value: 'billing', label: 'Billing' },
                { value: 'shipping', label: 'Shipping' },
              ]}
            />
          </Field>
          <Field label="Address line 1" htmlFor="address-line1" required error={state.fieldErrors?.line1}>
            <Input id="address-line1" name="line1" required maxLength={200} defaultValue={address?.line1} />
          </Field>
          <Field label="Address line 2" htmlFor="address-line2">
            <Input id="address-line2" name="line2" maxLength={200} defaultValue={address?.line2 ?? ''} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="City" htmlFor="address-city" required error={state.fieldErrors?.city}>
              <Input id="address-city" name="city" required maxLength={100} defaultValue={address?.city} />
            </Field>
            <Field label="PIN code" htmlFor="address-pincode" error={state.fieldErrors?.pincode}>
              <Input
                id="address-pincode"
                name="pincode"
                inputMode="numeric"
                maxLength={6}
                defaultValue={address?.pincode ?? ''}
              />
            </Field>
          </div>
          <Field label="State" htmlFor="address-state" required error={state.fieldErrors?.stateCode}>
            <FormSelect
              id="address-state"
              name="stateCode"
              options={STATE_OPTIONS}
              defaultValue={address?.stateCode}
              placeholder="Choose a state"
            />
          </Field>
          <div className="flex items-center gap-2">
            <Checkbox id="address-default" name="isDefault" defaultChecked={address?.isDefault ?? true} />
            <Label htmlFor="address-default" className="font-normal">
              Default address of this type
            </Label>
          </div>
        </>
      )}
    </ActionDialog>
  );
}

export function RemoveDialog({ action, what }: { action: Action; what: string }) {
  return (
    <ActionDialog
      title={`Remove ${what}?`}
      description="Documents already issued keep the details they were issued with."
      action={action}
      submitLabel="Remove"
      destructive
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${what}`}>
          <Trash2 />
        </Button>
      }
    />
  );
}
