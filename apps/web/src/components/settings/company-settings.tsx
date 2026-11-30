'use client';

import { ImageUp, Trash2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Field, FormMessage, FormSelect, SubmitButton, useActionForm } from '@/components/crm/form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { idle, type ActionState } from '@/lib/action-state';
import type { CompanySettings, GstReference } from '@/lib/billing';
import {
  removeLogo,
  saveBank,
  saveCompany,
  saveDocuments,
  uploadLogo,
} from '@/app/(dashboard)/settings/actions';

export function CompanyForm({
  settings,
  reference,
  canEdit,
}: {
  settings: CompanySettings;
  reference: GstReference;
  canEdit: boolean;
}) {
  const [state, onSubmit, pending] = useActionForm(saveCompany);
  const errors = state.fieldErrors ?? {};
  return (
    <Card>
      <CardHeader>
        <CardTitle>Company and GST registration</CardTitle>
        <CardDescription>
          Printed on every quotation and invoice. The state and PAN are taken from the GSTIN.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <fieldset disabled={!canEdit} className="contents">
            <Field label="Legal name" htmlFor="legalName" required error={errors.legalName}>
              <Input
                id="legalName"
                name="legalName"
                required
                maxLength={200}
                defaultValue={settings.legalName}
              />
            </Field>
            <Field
              label="Trade name"
              htmlFor="tradeName"
              error={errors.tradeName}
              hint="If different from the legal name"
            >
              <Input
                id="tradeName"
                name="tradeName"
                maxLength={200}
                defaultValue={settings.tradeName ?? ''}
              />
            </Field>
            <Field
              label="GSTIN"
              htmlFor="gstin"
              error={errors.gstin}
              hint="15 characters; checked with the GSTN check digit"
            >
              <Input
                id="gstin"
                name="gstin"
                maxLength={15}
                className="uppercase"
                defaultValue={settings.gstin ?? ''}
              />
            </Field>
            <Field label="PAN" htmlFor="pan" error={errors.pan}>
              <Input
                id="pan"
                name="pan"
                maxLength={10}
                className="uppercase"
                defaultValue={settings.pan ?? ''}
              />
            </Field>
            <Field
              label="Address line 1"
              htmlFor="addressLine1"
              error={errors.addressLine1}
              className="sm:col-span-2"
            >
              <Input
                id="addressLine1"
                name="addressLine1"
                maxLength={200}
                defaultValue={settings.addressLine1 ?? ''}
              />
            </Field>
            <Field
              label="Address line 2"
              htmlFor="addressLine2"
              error={errors.addressLine2}
              className="sm:col-span-2"
            >
              <Input
                id="addressLine2"
                name="addressLine2"
                maxLength={200}
                defaultValue={settings.addressLine2 ?? ''}
              />
            </Field>
            <Field label="City" htmlFor="city" error={errors.city}>
              <Input id="city" name="city" maxLength={100} defaultValue={settings.city ?? ''} />
            </Field>
            <Field label="PIN code" htmlFor="pincode" error={errors.pincode}>
              <Input
                id="pincode"
                name="pincode"
                inputMode="numeric"
                maxLength={6}
                defaultValue={settings.pincode ?? ''}
              />
            </Field>
            <Field
              label="State"
              htmlFor="stateCode"
              error={errors.stateCode}
              hint="Decides CGST and SGST or IGST"
            >
              <FormSelect
                id="stateCode"
                name="stateCode"
                defaultValue={settings.stateCode ?? 'none'}
                options={[
                  { value: 'none', label: 'Not set' },
                  ...reference.states.map((s) => ({ value: s.code, label: `${s.code} ${s.name}` })),
                ]}
              />
            </Field>
            <Field label="Phone" htmlFor="phone" error={errors.phone}>
              <Input
                id="phone"
                name="phone"
                inputMode="tel"
                maxLength={20}
                defaultValue={settings.phone ?? ''}
              />
            </Field>
            <Field label="E-mail" htmlFor="email" error={errors.email} hint="Customers' replies go here">
              <Input id="email" name="email" type="email" defaultValue={settings.email ?? ''} />
            </Field>
            <Field label="Website" htmlFor="website" error={errors.website}>
              <Input id="website" name="website" maxLength={200} defaultValue={settings.website ?? ''} />
            </Field>
            <Field
              label="Authorised signatory"
              htmlFor="signatoryName"
              error={errors.signatoryName}
              hint="Name printed under the signature"
            >
              <Input
                id="signatoryName"
                name="signatoryName"
                maxLength={120}
                defaultValue={settings.signatoryName ?? ''}
              />
            </Field>
            {canEdit ? (
              <div className="flex flex-col gap-3 sm:col-span-2">
                <FormMessage state={state} />
                <div>
                  <SubmitButton pending={pending}>Save company details</SubmitButton>
                </div>
              </div>
            ) : null}
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}

export function LogoForm({ logoFileId, canEdit }: { logoFileId: string | null; canEdit: boolean }) {
  const hasLogo = Boolean(logoFileId);
  const [state, onSubmit, pending] = useActionForm(uploadLogo);
  const [removeState, setRemoveState] = useState<ActionState>(idle);
  const [removing, startRemoving] = useTransition();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Logo</CardTitle>
        <CardDescription>PNG or JPEG up to 1 MB, printed at the top of documents.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {hasLogo ? (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated logo proxy
          <img
            src={`/settings/logo?v=${logoFileId}`}
            alt="Company logo"
            className="h-16 w-fit max-w-full rounded-md border bg-card object-contain p-2"
          />
        ) : (
          <p className="text-sm text-muted-foreground">No logo yet.</p>
        )}
        {canEdit ? (
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <Field label="Logo file" htmlFor="logo-file" error={state.fieldErrors?.file}>
              <Input id="logo-file" name="file" type="file" accept="image/png,image/jpeg" required />
            </Field>
            <FormMessage state={state} />
            <div className="flex gap-2">
              <SubmitButton pending={pending}>
                <ImageUp data-icon="inline-start" />
                Upload logo
              </SubmitButton>
              {hasLogo ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={removing}
                  onClick={() => startRemoving(async () => setRemoveState(await removeLogo()))}
                >
                  <Trash2 data-icon="inline-start" />
                  Remove
                </Button>
              ) : null}
            </div>
            {removeState.ok === false ? <FormMessage state={removeState} /> : null}
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function BankForm({ settings, canEdit }: { settings: CompanySettings; canEdit: boolean }) {
  const [state, onSubmit, pending] = useActionForm(saveBank);
  const errors = state.fieldErrors ?? {};
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bank details</CardTitle>
        <CardDescription>Printed on proforma and tax invoices so customers can pay.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <fieldset disabled={!canEdit} className="contents">
            <Field label="Bank" htmlFor="bankName" error={errors.bankName}>
              <Input id="bankName" name="bankName" maxLength={120} defaultValue={settings.bankName ?? ''} />
            </Field>
            <Field label="Account name" htmlFor="bankAccountName" error={errors.bankAccountName}>
              <Input
                id="bankAccountName"
                name="bankAccountName"
                maxLength={120}
                defaultValue={settings.bankAccountName ?? ''}
              />
            </Field>
            <Field label="Account number" htmlFor="bankAccountNumber" error={errors.bankAccountNumber}>
              <Input
                id="bankAccountNumber"
                name="bankAccountNumber"
                inputMode="numeric"
                maxLength={18}
                defaultValue={settings.bankAccountNumber ?? ''}
              />
            </Field>
            <Field label="IFSC" htmlFor="bankIfsc" error={errors.bankIfsc}>
              <Input
                id="bankIfsc"
                name="bankIfsc"
                maxLength={11}
                className="uppercase"
                defaultValue={settings.bankIfsc ?? ''}
              />
            </Field>
            <Field label="Branch" htmlFor="bankBranch" error={errors.bankBranch}>
              <Input
                id="bankBranch"
                name="bankBranch"
                maxLength={120}
                defaultValue={settings.bankBranch ?? ''}
              />
            </Field>
            <Field label="UPI ID" htmlFor="upiId" error={errors.upiId}>
              <Input id="upiId" name="upiId" maxLength={100} defaultValue={settings.upiId ?? ''} />
            </Field>
            {canEdit ? (
              <div className="flex flex-col gap-3 sm:col-span-2">
                <FormMessage state={state} />
                <div>
                  <SubmitButton pending={pending}>Save bank details</SubmitButton>
                </div>
              </div>
            ) : null}
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}

export function DocumentSettingsForm({ settings, canEdit }: { settings: CompanySettings; canEdit: boolean }) {
  const [state, onSubmit, pending] = useActionForm(saveDocuments);
  const errors = state.fieldErrors ?? {};
  const prefixes: [keyof CompanySettings & string, string, string][] = [
    ['quotationPrefix', 'Quotations', 'QT'],
    ['proformaPrefix', 'Proforma invoices', 'PI'],
    ['invoicePrefix', 'Tax invoices', 'INV'],
    ['creditNotePrefix', 'Credit notes', 'CN'],
    ['debitNotePrefix', 'Debit notes', 'DN'],
    ['receiptPrefix', 'Payment receipts', 'RCT'],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Numbering, terms and branding</CardTitle>
        <CardDescription>
          Numbers look like INV/26-27/0001: consecutive per financial year. Invoice and note prefixes are at
          most 5 characters so numbers stay within GST&apos;s 16-character limit.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-3">
          <fieldset disabled={!canEdit} className="contents">
            {prefixes.map(([name, label]) => (
              <Field key={name} label={`${label} prefix`} htmlFor={name} error={errors[name]}>
                <Input
                  id={name}
                  name={name}
                  className="uppercase"
                  maxLength={10}
                  defaultValue={String(settings[name] ?? '')}
                />
              </Field>
            ))}
            <Field
              label="Quotation validity (days)"
              htmlFor="quotationValidityDays"
              error={errors.quotationValidityDays}
            >
              <Input
                id="quotationValidityDays"
                name="quotationValidityDays"
                type="number"
                min={1}
                max={365}
                defaultValue={settings.quotationValidityDays}
              />
            </Field>
            <Field label="Payment due after (days)" htmlFor="invoiceDueDays" error={errors.invoiceDueDays}>
              <Input
                id="invoiceDueDays"
                name="invoiceDueDays"
                type="number"
                min={0}
                max={365}
                defaultValue={settings.invoiceDueDays}
              />
            </Field>
            <Field label="Document colour" htmlFor="brandColor" error={errors.brandColor}>
              <Input
                id="brandColor"
                name="brandColor"
                type="color"
                className="h-9 w-20 p-1"
                defaultValue={settings.brandColor}
              />
            </Field>
            <div className="flex items-center gap-3 sm:col-span-3">
              <Checkbox id="roundOffTotals" name="roundOffTotals" defaultChecked={settings.roundOffTotals} />
              <Label htmlFor="roundOffTotals" className="font-normal">
                Round totals to the nearest rupee (the difference is shown as round off)
              </Label>
            </div>
            <Field
              label="Default terms and conditions"
              htmlFor="defaultTerms"
              error={errors.defaultTerms}
              className="sm:col-span-3"
            >
              <Textarea
                id="defaultTerms"
                name="defaultTerms"
                rows={5}
                maxLength={5000}
                defaultValue={settings.defaultTerms ?? ''}
              />
            </Field>
            <Field
              label="Default payment terms"
              htmlFor="defaultPaymentTerms"
              error={errors.defaultPaymentTerms}
              className="sm:col-span-3"
            >
              <Textarea
                id="defaultPaymentTerms"
                name="defaultPaymentTerms"
                rows={2}
                maxLength={2000}
                defaultValue={settings.defaultPaymentTerms ?? ''}
              />
            </Field>
            {canEdit ? (
              <div className="flex flex-col gap-3 sm:col-span-3">
                <FormMessage state={state} />
                <div>
                  <SubmitButton pending={pending}>Save document settings</SubmitButton>
                </div>
              </div>
            ) : null}
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}
