import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBody, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { notFound, unprocessable } from '../../common/errors';
import { gstin, gstinParts, ifsc, pan } from '../../common/india';
import type { AuthContext } from '../../common/request-context';
import { email, optionalText, stateCode, text } from '../../common/schemas';
import { SystemDb, TenantDb } from '../../prisma/tenant-db.service';
import { Ctx, Member, RequirePermission } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';
import { formatDocumentNumber } from '../core/numbering';
import { FileStore, sendFile, type UploadedFileData } from '../files/files';
import { uploadInterceptor } from '../products/product-extras.controller';
import { isPrintableImage } from '../billing/pdf/pdf-renderer';

const prefix = (max: number) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .regex(new RegExp(`^[A-Z0-9]{1,${max}}$`), `1-${max} letters or digits`);

export const companySettingsBody = z
  .object({
    legalName: text(200),
    tradeName: optionalText(200),
    gstin: gstin.nullable(),
    pan: pan.nullable(),
    stateCode: stateCode.nullable(),
    addressLine1: optionalText(200),
    addressLine2: optionalText(200),
    city: optionalText(100),
    pincode: z
      .string()
      .regex(/^\d{6}$/, 'must be a 6-digit PIN code')
      .nullable(),
    phone: optionalText(20),
    email: email.nullable(),
    website: optionalText(200),
    bankName: optionalText(120),
    bankAccountName: optionalText(120),
    bankAccountNumber: z
      .string()
      .regex(/^\d{6,18}$/, 'must be 6-18 digits')
      .nullable(),
    bankIfsc: ifsc.nullable(),
    bankBranch: optionalText(120),
    upiId: z
      .string()
      .regex(/^[\w.-]{2,256}@[a-zA-Z]{2,64}$/, 'is not a valid UPI id')
      .nullable(),
    leadPrefix: prefix(10),
    quotationPrefix: prefix(10),
    proformaPrefix: prefix(10),
    /** Short so invoice numbers stay within GST's 16-character limit (e.g. INV/26-27/0001). */
    invoicePrefix: prefix(5),
    receiptPrefix: prefix(10),
    /** Credit and debit note numbers have the same 16-character limit as invoice numbers. */
    creditNotePrefix: prefix(5),
    debitNotePrefix: prefix(5),
    brandColor: z
      .string()
      .trim()
      .regex(/^#[0-9A-Fa-f]{6}$/, 'must be a colour like #1D4ED8')
      .transform((value) => value.toUpperCase()),
    signatoryName: optionalText(120),
    fyStartMonth: z.number().int().min(1).max(12),
    quotationValidityDays: z.number().int().min(1).max(365),
    invoiceDueDays: z.number().int().min(0).max(365),
    defaultTerms: optionalText(5000),
    defaultPaymentTerms: optionalText(2000),
    roundOffTotals: z.boolean(),
  })
  .partial();

const organizationBody = z
  .object({
    name: text(200),
    timezone: z.string().refine((zone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, 'is not a valid IANA time zone'),
  })
  .partial();

@Injectable()
export class SettingsService {
  constructor(
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly audit: AuditService,
    private readonly files: FileStore,
  ) {}

  getCompany(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, (tx) =>
      tx.companySettings.findUniqueOrThrow({ where: { organizationId: ctx.organizationId } }),
    );
  }

  /** Replaces the logo printed on quotations and invoices (PNG or JPEG, max 1 MB). */
  async uploadLogo(ctx: AuthContext, upload: UploadedFileData | undefined) {
    const contentType = this.files.validate('company_logo', upload);
    // The logo exists to be printed: refuse one the PDF engine cannot draw.
    if (!(await isPrintableImage(`data:${contentType};base64,${upload!.buffer.toString('base64')}`))) {
      throw unprocessable(
        'UNPRINTABLE_IMAGE',
        'This image cannot be printed on quotations and invoices (for example an interlaced PNG). Save it as a standard PNG or JPEG and upload it again.',
        [{ path: 'file', message: 'cannot be printed' }],
      );
    }
    const { after, replacedKey } = await this.db.run(ctx.organizationId, async (tx) => {
      const before = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
      });
      const stored = await this.files.save(tx, ctx, 'company_logo', upload);
      const updated = await tx.companySettings.update({
        where: { organizationId: ctx.organizationId },
        data: { logoFileId: stored.id, updatedById: ctx.userId },
      });
      const replaced = before.logoFileId
        ? await tx.storedFile.delete({ where: { id: before.logoFileId }, select: { storageKey: true } })
        : null;
      await this.audit.record(tx, ctx, {
        action: 'settings.logo_updated',
        entityType: 'company_settings',
        entityId: ctx.organizationId,
        before: { logoFileId: before.logoFileId },
        after: { logoFileId: updated.logoFileId, file: stored },
      });
      return { after: updated, replacedKey: replaced?.storageKey ?? null };
    });
    // The old logo's S3 object goes only after the database change has committed.
    await this.files.discard([replacedKey]);
    return after;
  }

  async removeLogo(ctx: AuthContext) {
    const removedKey = await this.db.run(ctx.organizationId, async (tx) => {
      const before = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
      });
      if (!before.logoFileId) {
        return null;
      }
      const removed = await tx.storedFile.delete({
        where: { id: before.logoFileId },
        select: { storageKey: true },
      });
      await this.audit.record(tx, ctx, {
        action: 'settings.logo_removed',
        entityType: 'company_settings',
        entityId: ctx.organizationId,
        before: { logoFileId: before.logoFileId },
      });
      return removed.storageKey;
    });
    await this.files.discard([removedKey]);
  }

  logo(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const settings = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
        select: { logoFileId: true },
      });
      if (!settings.logoFileId) {
        throw notFound('Logo');
      }
      return this.files.read(tx, ctx.organizationId, settings.logoFileId);
    });
  }

  /**
   * Checks the company set-up against the GST invoicing rules this CRM can verify (CGST rule 46
   * and 53). It does not replace a review by a GST practitioner.
   */
  gstReadiness(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const s = await tx.companySettings.findUniqueOrThrow({ where: { organizationId: ctx.organizationId } });
      const [withoutHsn, shortHsn] = await Promise.all([
        tx.product.count({
          where: { organizationId: ctx.organizationId, deletedAt: null, isActive: true, hsnCode: null },
        }),
        tx.product.count({
          where: {
            organizationId: ctx.organizationId,
            deletedAt: null,
            isActive: true,
            hsnCode: { not: null },
            NOT: { hsnCode: { startsWith: '99' } },
          },
        }),
      ]);
      const fourDigitHsn = await tx.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS count FROM products
        WHERE organization_id = ${ctx.organizationId}::uuid AND deleted_at IS NULL AND is_active
          AND hsn_code IS NOT NULL AND length(hsn_code) = 4`;
      type Check = {
        key: string;
        label: string;
        status: 'ok' | 'missing' | 'warning' | 'info';
        message: string;
      };
      const checks: Check[] = [];
      const add = (key: string, label: string, status: Check['status'], message: string) =>
        checks.push({ key, label, status, message });
      const longest = (prefix: string) => formatDocumentNumber(prefix, '2026-27', 99999).length;

      add(
        'legal_name',
        'Legal name',
        s.legalName ? 'ok' : 'missing',
        s.legalName ? s.legalName : 'Add the registered legal name',
      );
      add(
        'gstin',
        'GSTIN',
        s.gstin ? 'ok' : 'missing',
        s.gstin ? `${s.gstin} (state ${s.stateCode})` : 'Tax invoices cannot be issued without your GSTIN',
      );
      const addressOk = Boolean(s.addressLine1 && s.city && s.pincode && s.stateCode);
      add(
        'address',
        'Registered address',
        addressOk ? 'ok' : 'missing',
        addressOk
          ? 'Address, city, PIN code and state are set'
          : 'Add address line 1, city, PIN code and state',
      );
      for (const [key, label, prefix] of [
        ['invoice_prefix', 'Invoice numbers', s.invoicePrefix],
        ['credit_note_prefix', 'Credit note numbers', s.creditNotePrefix],
        ['debit_note_prefix', 'Debit note numbers', s.debitNotePrefix],
      ] as const) {
        const sample = formatDocumentNumber(prefix, '2026-27', 1);
        add(
          key,
          label,
          longest(prefix) <= 16 ? 'ok' : 'warning',
          longest(prefix) <= 16
            ? `${sample}: consecutive per financial year, at most 16 characters`
            : `${sample}: very high counts would exceed 16 characters; use a shorter prefix`,
        );
      }
      add(
        'financial_year',
        'Financial year',
        s.fyStartMonth === 4 ? 'ok' : 'warning',
        s.fyStartMonth === 4 ? 'April to March' : 'GST financial years run from April to March',
      );
      add(
        'hsn',
        'HSN/SAC codes on products',
        withoutHsn === 0 ? 'ok' : 'warning',
        withoutHsn === 0
          ? 'Every active product has an HSN/SAC code'
          : `${withoutHsn} active product(s) have no HSN/SAC code`,
      );
      const fourDigits = Number(fourDigitHsn[0]?.count ?? 0);
      if (shortHsn > 0 && fourDigits > 0) {
        add(
          'hsn_digits',
          'HSN code length',
          'info',
          `${fourDigits} product(s) use 4-digit HSN codes. 6 digits are required when aggregate turnover exceeded Rs 5 crore in the previous year`,
        );
      }
      add(
        'signatory',
        'Authorised signatory',
        s.signatoryName ? 'ok' : 'warning',
        s.signatoryName
          ? `${s.signatoryName}; invoices must still be signed (by hand or digitally)`
          : 'Add the name printed under the signature',
      );
      add(
        'bank',
        'Bank details',
        s.bankAccountNumber && s.bankIfsc ? 'ok' : 'warning',
        s.bankAccountNumber && s.bankIfsc
          ? 'Printed on proforma and tax invoices'
          : 'Add bank details so customers can pay',
      );
      add(
        'e_invoice',
        'E-invoicing (IRN)',
        'info',
        'Required when aggregate turnover exceeds Rs 5 crore. This CRM does not generate IRNs yet; register those invoices on the IRP',
      );
      return { ready: checks.every((check) => check.status !== 'missing'), checks };
    });
  }

  updateCompany(ctx: AuthContext, body: z.infer<typeof companySettingsBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await tx.companySettings.findUniqueOrThrow({
        where: { organizationId: ctx.organizationId },
      });
      const merged = { ...before, ...body };
      // The GSTIN embeds the state code and PAN; keep them consistent.
      if (merged.gstin) {
        const parts = gstinParts(merged.gstin);
        if (body.stateCode !== undefined && body.stateCode !== null && body.stateCode !== parts.stateCode) {
          throw unprocessable('GSTIN_STATE_MISMATCH', `The GSTIN belongs to state ${parts.stateCode}`);
        }
        if (body.pan !== undefined && body.pan !== null && body.pan !== parts.pan) {
          throw unprocessable('GSTIN_PAN_MISMATCH', 'The PAN does not match the GSTIN');
        }
        merged.stateCode = parts.stateCode;
        merged.pan = parts.pan;
      }
      if (body.fyStartMonth !== undefined && body.fyStartMonth !== before.fyStartMonth) {
        const issued = await tx.taxInvoice.count({
          where: { organizationId: ctx.organizationId, status: { not: 'draft' } },
        });
        if (issued > 0) {
          throw unprocessable(
            'FINANCIAL_YEAR_LOCKED',
            'The financial year cannot change after invoices have been issued',
          );
        }
      }
      const { organizationId: _org, createdAt: _created, updatedAt: _updated, ...data } = merged;
      const after = await tx.companySettings.update({
        where: { organizationId: ctx.organizationId },
        data: { ...data, updatedById: ctx.userId },
      });
      await this.audit.record(tx, ctx, {
        action: 'settings.updated',
        entityType: 'company_settings',
        entityId: ctx.organizationId,
        before,
        after,
      });
      return after;
    });
  }

  getOrganization(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, (tx) =>
      tx.organization.findUniqueOrThrow({
        where: { id: ctx.organizationId },
        select: { id: true, name: true, slug: true, timezone: true, status: true, createdAt: true },
      }),
    );
  }

  async updateOrganization(ctx: AuthContext, body: z.infer<typeof organizationBody>) {
    // Organisation rows are read-only for the application role; this system update is limited
    // to the caller's own organisation id.
    const before = await this.getOrganization(ctx);
    const after = await this.system.client.organization.update({
      where: { id: ctx.organizationId },
      data: body,
      select: { id: true, name: true, slug: true, timezone: true, status: true, createdAt: true },
    });
    await this.db.run(ctx.organizationId, (tx) =>
      this.audit.record(tx, ctx, {
        action: 'organization.updated',
        entityType: 'organization',
        entityId: ctx.organizationId,
        before,
        after,
      }),
    );
    return after;
  }
}

@ApiTags('Company settings')
@Controller()
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get('organization')
  @Member()
  @ApiOperation({ summary: 'The current organisation' })
  organization(@Ctx() ctx: AuthContext) {
    return this.settings.getOrganization(ctx);
  }

  @Patch('organization')
  @RequirePermission('settings.update')
  @ApiOperation({ summary: 'Rename the organisation or change its time zone' })
  updateOrganization(
    @Ctx() ctx: AuthContext,
    @Body({ schema: organizationBody }) body: z.infer<typeof organizationBody>,
  ) {
    return this.settings.updateOrganization(ctx, body);
  }

  @Get('settings/company')
  @RequirePermission('settings.read')
  @ApiOperation({ summary: 'Company profile, GST registration, bank details and document numbering' })
  company(@Ctx() ctx: AuthContext) {
    return this.settings.getCompany(ctx);
  }

  @Patch('settings/company')
  @RequirePermission('settings.update')
  @ApiOperation({
    summary: 'Update company settings',
    description:
      'State code and PAN are derived from the GSTIN. The financial year start month is locked once invoices exist.',
  })
  updateCompany(
    @Ctx() ctx: AuthContext,
    @Body({ schema: companySettingsBody }) body: z.infer<typeof companySettingsBody>,
  ) {
    return this.settings.updateCompany(ctx, body);
  }

  @Get('settings/gst-readiness')
  @RequirePermission('settings.read')
  @ApiOperation({
    summary: 'Checks the company set-up against the GST invoice rules (GSTIN, address, numbering, HSN)',
    description: 'A practical checklist, not legal advice: have a GST practitioner review before go-live.',
  })
  gstReadiness(@Ctx() ctx: AuthContext) {
    return this.settings.gstReadiness(ctx);
  }

  @Post('settings/company/logo')
  @RequirePermission('settings.update')
  @UseInterceptors(uploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({ summary: 'Upload the company logo printed on documents (PNG or JPEG, max 1 MB)' })
  uploadLogo(@Ctx() ctx: AuthContext, @UploadedFile() file: UploadedFileData | undefined) {
    return this.settings.uploadLogo(ctx, file);
  }

  @Get('settings/company/logo')
  @Member()
  @ApiProduces('image/png', 'image/jpeg')
  @ApiOperation({ summary: 'The company logo' })
  async logo(@Ctx() ctx: AuthContext, @Res() res: Response): Promise<void> {
    sendFile(res, await this.settings.logo(ctx));
  }

  @Delete('settings/company/logo')
  @RequirePermission('settings.update')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the company logo' })
  async removeLogo(@Ctx() ctx: AuthContext): Promise<void> {
    await this.settings.removeLogo(ctx);
  }
}
