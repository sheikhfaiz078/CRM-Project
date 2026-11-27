import { Body, Controller, Get, Injectable, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { unprocessable } from '../../common/errors';
import { gstin, gstinParts, ifsc, pan } from '../../common/india';
import type { AuthContext } from '../../common/request-context';
import { email, optionalText, stateCode, text } from '../../common/schemas';
import { SystemDb, TenantDb } from '../../prisma/tenant-db.service';
import { Ctx, Member, RequirePermission } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';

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
  ) {}

  getCompany(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, (tx) =>
      tx.companySettings.findUniqueOrThrow({ where: { organizationId: ctx.organizationId } }),
    );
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
}
