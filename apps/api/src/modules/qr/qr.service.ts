import { createHash, createHmac, hkdfSync, randomBytes, randomInt } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma, QrCampaign } from '@crm/db';
import QRCode from 'qrcode';
import { z } from 'zod';
import { dateOnly, localDate } from '../../common/dates';
import { AppError, badRequest, notFound, unprocessable } from '../../common/errors';
import { phoneE164 } from '../../common/india';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { safeEqual } from '../../common/secret-box';
import { email, isoDate, optionalText, quantity, queryBoolean, text } from '../../common/schemas';
import { ENV, type Env } from '../../config/env';
import { SystemDb, TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { AuditService, type SystemActor } from '../core/audit.service';
import { Notifier } from '../core/notifier.service';
import { formatDocumentNumber, NumberingService } from '../core/numbering';
import { LeadsService } from '../leads/leads.service';

const CHANNELS = [
  'exhibition',
  'website',
  'brochure',
  'advertisement',
  'packaging',
  'store',
  'other',
] as const;
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A form token older than this is rejected (the page must be reloaded). */
const FORM_TOKEN_MAX_AGE_MS = 4 * 60 * 60 * 1000;
/** At most this many submissions per mobile number per hour across the organisation. */
const MAX_SUBMISSIONS_PER_PHONE_PER_HOUR = 3;

const landingFields = {
  landingTitle: optionalText(150),
  landingDescription: optionalText(2000),
  thankYouMessage: optionalText(500),
  brandColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'must be a colour like #1D4ED8')
    .nullish(),
  askCompany: z.boolean().optional(),
  askEmail: z.boolean().optional(),
  requireEmail: z.boolean().optional(),
  askCity: z.boolean().optional(),
  askQuantity: z.boolean().optional(),
};

export const codeBody = z.object({
  label: text(150),
  productId: z.uuid().nullish().describe('Makes this a product-specific QR code'),
  assignmentMode: z.enum(['manual', 'fixed', 'round_robin']).default('round_robin'),
  fixedAssigneeId: z.uuid().nullish(),
  isActive: z.boolean().default(true),
});

export const campaignBody = z
  .object({
    name: text(150),
    description: optionalText(1000),
    channel: z.enum(CHANNELS).default('other'),
    startsOn: isoDate.nullish(),
    endsOn: isoDate.nullish(),
    isActive: z.boolean().default(true),
    ...landingFields,
    mainCode: codeBody
      .partial({ label: true })
      .optional()
      .describe('The campaign’s main QR code, created with the campaign'),
  })
  .refine((b) => !b.startsOn || !b.endsOn || b.startsOn <= b.endsOn, {
    message: 'must be on or after startsOn',
    path: ['endsOn'],
  });
export const updateCampaignBody = z.object({
  name: text(150).optional(),
  description: optionalText(1000),
  channel: z.enum(CHANNELS).optional(),
  startsOn: isoDate.nullish(),
  endsOn: isoDate.nullish(),
  isActive: z.boolean().optional(),
  ...landingFields,
});
export const listCampaignsQuery = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional(),
  isActive: queryBoolean.optional(),
  channel: z.enum(CHANNELS).optional(),
  sort: sortParam(['name', 'createdAt', 'startsOn'], '-createdAt'),
});
export const listSubmissionsQuery = z.object({
  ...pagination,
  campaignId: z.uuid().optional(),
  qrCodeId: z.uuid().optional(),
  duplicate: queryBoolean.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export const imageQuery = z.object({
  format: z.enum(['svg', 'png']).default('svg'),
  size: z.coerce.number().int().min(128).max(2048).default(512),
});
export const publicFormQuery = z.object({
  preview: queryBoolean.optional().describe('Staff preview: the visit is not counted as a scan'),
});
export const publicSubmissionBody = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'enter your name')
    .max(120)
    .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u, 'use letters only'),
  mobile: phoneE164,
  email: email.nullish(),
  companyName: optionalText(200),
  city: optionalText(100),
  message: optionalText(2000),
  quantity: quantity.nullish(),
  whatsappConsent: z.boolean().default(false).describe('True only when the person ticked the opt-in box'),
  formToken: z
    .string()
    .max(200)
    .describe('Token from GET /public/qr/{code}; proves the form was loaded first'),
  website: z.string().max(200).optional().describe('Honeypot: must be left empty (hidden field)'),
});

function newCode(): string {
  return Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

const codeInclude = {
  product: { select: { id: true, name: true, sku: true } },
  fixedAssignee: { select: { id: true, name: true } },
  campaign: { select: { id: true, name: true } },
  _count: { select: { submissions: true, leads: true } },
} satisfies Prisma.QrCodeInclude;

export interface CampaignStats {
  scans: number;
  submissions: number;
  enquiries: number;
  leads: number;
  won: number;
  conversionPercent: number | null;
}

const EMPTY_STATS: CampaignStats = {
  scans: 0,
  submissions: 0,
  enquiries: 0,
  leads: 0,
  won: 0,
  conversionPercent: null,
};

@Injectable()
export class QrService {
  private readonly logger = new Logger(QrService.name);
  private readonly formKey: Buffer;
  private readonly minFillMs: number;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly numbering: NumberingService,
    private readonly leads: LeadsService,
  ) {
    // Form tokens are signed with a key derived from the data key, so every API instance accepts them.
    this.formKey = env.DATA_ENCRYPTION_KEY
      ? Buffer.from(
          hkdfSync(
            'sha256',
            Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64'),
            Buffer.alloc(0),
            'crm:qr-form-token:v1',
            32,
          ),
        )
      : randomBytes(32);
    if (!env.DATA_ENCRYPTION_KEY && env.NODE_ENV === 'production') {
      this.logger.warn('DATA_ENCRYPTION_KEY is not set: QR form tokens only work on this API instance');
    }
    this.minFillMs = env.QR_FORM_MIN_FILL_SECONDS * 1000;
  }

  publicUrl(code: string): string {
    return new URL(`/q/${code}`, this.env.PUBLIC_WEB_URL).toString();
  }

  // ── Campaigns ─────────────────────────────────────────────────────────────

  listCampaigns(ctx: AuthContext, query: z.infer<typeof listCampaignsQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.QrCampaignWhereInput = {
        organizationId: ctx.organizationId,
        deletedAt: null,
        isActive: query.isActive,
        channel: query.channel,
        ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.qrCampaign.findMany({
          where,
          include: { _count: { select: { codes: true } } },
          orderBy: toOrderBy(query.sort),
          ...pageArgs(query),
        }),
        tx.qrCampaign.count({ where }),
      ]);
      const stats = await this.campaignStats(
        tx,
        ctx,
        rows.map((r) => r.id),
      );
      return toPage(
        rows.map((row) => ({ ...row, stats: stats.get(row.id) ?? EMPTY_STATS })),
        total,
        query,
      );
    });
  }

  getCampaign(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const campaign = await this.findCampaign(tx, ctx, id);
      const stats = await this.campaignStats(tx, ctx, [id]);
      return { ...campaign, stats: stats.get(id) ?? EMPTY_STATS };
    });
  }

  /** Creates the campaign together with its main (unique) QR code. */
  createCampaign(ctx: AuthContext, body: z.infer<typeof campaignBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const { mainCode, startsOn, endsOn, ...fields } = body;
      const campaign = await tx.qrCampaign.create({
        data: {
          ...fields,
          organizationId: ctx.organizationId,
          startsOn: startsOn ? dateOnly(startsOn) : null,
          endsOn: endsOn ? dateOnly(endsOn) : null,
          createdById: ctx.userId,
        },
      });
      const code = await this.insertCode(tx, ctx, campaign.id, {
        label: mainCode?.label ?? 'Main QR code',
        productId: mainCode?.productId ?? null,
        assignmentMode: mainCode?.assignmentMode ?? 'round_robin',
        fixedAssigneeId: mainCode?.fixedAssigneeId ?? null,
        isActive: true,
      });
      await this.audit.record(tx, ctx, {
        action: 'qr_campaign.created',
        entityType: 'qr_campaign',
        entityId: campaign.id,
        after: { ...campaign, mainCode: code.code },
      });
      return { ...campaign, codes: [code], stats: EMPTY_STATS };
    });
  }

  updateCampaign(ctx: AuthContext, id: string, body: z.infer<typeof updateCampaignBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findCampaign(tx, ctx, id);
      const startsOn =
        body.startsOn === undefined ? before.startsOn : body.startsOn ? dateOnly(body.startsOn) : null;
      const endsOn = body.endsOn === undefined ? before.endsOn : body.endsOn ? dateOnly(body.endsOn) : null;
      if (startsOn && endsOn && startsOn > endsOn) {
        throw badRequest('VALIDATION_FAILED', 'The request is not valid', [
          { path: 'endsOn', message: 'must be on or after startsOn' },
        ]);
      }
      const { startsOn: _s, endsOn: _e, ...fields } = body;
      const after = await tx.qrCampaign.update({ where: { id }, data: { ...fields, startsOn, endsOn } });
      await this.audit.record(tx, ctx, {
        action: 'qr_campaign.updated',
        entityType: 'qr_campaign',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  removeCampaign(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findCampaign(tx, ctx, id);
      await tx.qrCampaign.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await tx.qrCode.updateMany({ where: { campaignId: id }, data: { isActive: false } });
      await this.audit.record(tx, ctx, {
        action: 'qr_campaign.deleted',
        entityType: 'qr_campaign',
        entityId: id,
        before,
      });
    });
  }

  // ── Codes ─────────────────────────────────────────────────────────────────

  listCodes(ctx: AuthContext, campaignId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findCampaign(tx, ctx, campaignId);
      const codes = await tx.qrCode.findMany({
        where: { organizationId: ctx.organizationId, campaignId },
        include: codeInclude,
        orderBy: { createdAt: 'asc' },
      });
      return codes.map((code) => ({ ...code, publicUrl: this.publicUrl(code.code) }));
    });
  }

  createCode(ctx: AuthContext, campaignId: string, body: z.infer<typeof codeBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findCampaign(tx, ctx, campaignId);
      const code = await this.insertCode(tx, ctx, campaignId, body);
      await this.audit.record(tx, ctx, {
        action: 'qr_code.created',
        entityType: 'qr_code',
        entityId: code.id,
        after: code,
      });
      return code;
    });
  }

  private async insertCode(
    tx: Tx,
    ctx: AuthContext,
    campaignId: string,
    body: {
      label: string;
      productId?: string | null;
      assignmentMode: 'manual' | 'fixed' | 'round_robin';
      fixedAssigneeId?: string | null;
      isActive: boolean;
    },
  ) {
    await this.validateCodeSettings(tx, ctx, body);
    let code = newCode();
    // Platform-wide uniqueness is checked as the owner (codes of other organisations are invisible).
    while (await this.system.client.qrCode.findUnique({ where: { code }, select: { id: true } })) {
      code = newCode();
    }
    const created = await tx.qrCode.create({
      data: {
        organizationId: ctx.organizationId,
        campaignId,
        code,
        label: body.label,
        productId: body.productId ?? null,
        assignmentMode: body.assignmentMode,
        fixedAssigneeId: body.assignmentMode === 'fixed' ? body.fixedAssigneeId : null,
        isActive: body.isActive,
      },
      include: codeInclude,
    });
    return { ...created, publicUrl: this.publicUrl(created.code) };
  }

  getCode(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const code = await this.findCode(tx, ctx, id);
      return { ...code, publicUrl: this.publicUrl(code.code) };
    });
  }

  updateCode(ctx: AuthContext, id: string, body: Partial<z.infer<typeof codeBody>>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findCode(tx, ctx, id);
      const merged = {
        assignmentMode: body.assignmentMode ?? before.assignmentMode,
        fixedAssigneeId: body.fixedAssigneeId === undefined ? before.fixedAssigneeId : body.fixedAssigneeId,
        productId: body.productId === undefined ? before.productId : body.productId,
      };
      await this.validateCodeSettings(tx, ctx, merged);
      const after = await tx.qrCode.update({
        where: { id },
        data: {
          label: body.label,
          isActive: body.isActive,
          productId: merged.productId,
          assignmentMode: merged.assignmentMode,
          fixedAssigneeId: merged.assignmentMode === 'fixed' ? merged.fixedAssigneeId : null,
        },
        include: codeInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'qr_code.updated',
        entityType: 'qr_code',
        entityId: id,
        before,
        after,
      });
      return { ...after, publicUrl: this.publicUrl(after.code) };
    });
  }

  async image(ctx: AuthContext, id: string, query: z.infer<typeof imageQuery>) {
    const code = await this.db.run(ctx.organizationId, (tx) => this.findCode(tx, ctx, id));
    const url = this.publicUrl(code.code);
    const options = { width: query.size, margin: 2, errorCorrectionLevel: 'M' as const };
    if (query.format === 'png') {
      return {
        contentType: 'image/png',
        body: await QRCode.toBuffer(url, { ...options, type: 'png' }),
        code: code.code,
      };
    }
    return {
      contentType: 'image/svg+xml',
      body: await QRCode.toString(url, { ...options, type: 'svg' }),
      code: code.code,
    };
  }

  listSubmissions(ctx: AuthContext, query: z.infer<typeof listSubmissionsQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const where: Prisma.QrSubmissionWhereInput = {
        organizationId: ctx.organizationId,
        qrCodeId: query.qrCodeId,
        qrCode: query.campaignId ? { campaignId: query.campaignId } : undefined,
        isDuplicate: query.duplicate,
        createdAt: {
          gte: query.from ? dateOnly(query.from) : undefined,
          lt: query.to ? new Date(dateOnly(query.to).getTime() + 86_400_000) : undefined,
        },
      };
      const [rows, total] = await Promise.all([
        tx.qrSubmission.findMany({
          where,
          include: {
            qrCode: {
              select: { id: true, code: true, label: true, campaign: { select: { id: true, name: true } } },
            },
            lead: {
              select: {
                id: true,
                leadNumber: true,
                status: true,
                assignedTo: { select: { id: true, name: true } },
              },
            },
          },
          omit: { ipHash: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...pageArgs(query),
        }),
        tx.qrSubmission.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  // ── Public landing page and enquiry form ──────────────────────────────────

  /**
   * Everything the public landing page needs. Counts the visit as a scan (except staff previews)
   * and issues a signed form token used for spam protection. Never exposes prices or staff data.
   */
  async publicForm(code: string, preview = false) {
    const qr = await this.activeCode(code);
    if (!preview) {
      await this.system.client.qrCode.update({ where: { id: qr.id }, data: { scanCount: { increment: 1 } } });
    }
    const product = qr.productId
      ? await this.system.client.product.findFirst({
          where: { id: qr.productId, organizationId: qr.organizationId, deletedAt: null, isActive: true },
          select: {
            name: true,
            description: true,
            unit: true,
            specifications: {
              select: { attribute: true, value: true, unit: true },
              orderBy: [{ sortOrder: 'asc' }, { attribute: 'asc' }],
            },
          },
        })
      : null;
    const campaign = qr.campaign;
    return {
      code: qr.code,
      organizationName: qr.organization.settings?.tradeName ?? qr.organization.name,
      campaignName: campaign.name,
      landing: {
        title: campaign.landingTitle ?? campaign.name,
        description: campaign.landingDescription ?? campaign.description,
        brandColor: campaign.brandColor,
        fields: {
          company: campaign.askCompany,
          email: campaign.askEmail || campaign.requireEmail,
          emailRequired: campaign.requireEmail,
          city: campaign.askCity,
          quantity: campaign.askQuantity,
        },
      },
      product,
      formToken: this.issueFormToken(qr.code),
    };
  }

  async submit(
    code: string,
    input: z.infer<typeof publicSubmissionBody>,
    client: { ip?: string; userAgent?: string },
  ) {
    if (input.website) {
      throw badRequest('SUBMISSION_REJECTED', 'The form could not be submitted');
    }
    this.verifyFormToken(code.toLowerCase(), input.formToken);
    const qr = await this.activeCode(code);
    const campaign = qr.campaign;
    // Only keep the fields this campaign asks for.
    const body = {
      ...input,
      companyName: campaign.askCompany ? input.companyName : null,
      email: campaign.askEmail || campaign.requireEmail ? input.email : null,
      city: campaign.askCity ? input.city : null,
      quantity: campaign.askQuantity ? input.quantity : null,
    };
    if (campaign.requireEmail && !body.email) {
      throw badRequest('VALIDATION_FAILED', 'The request is not valid', [
        { path: 'email', message: 'enter your e-mail address' },
      ]);
    }

    const actor: SystemActor = {
      organizationId: qr.organizationId,
      ip: client.ip,
      userAgent: client.userAgent,
    };
    return this.db.run(qr.organizationId, async (tx) => {
      // One submission at a time per phone number, so duplicates and limits are detected reliably.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`enquiry:${qr.organizationId}:${body.mobile}`}))`;
      const recent = await tx.qrSubmission.count({
        where: {
          organizationId: qr.organizationId,
          mobileE164: body.mobile,
          createdAt: { gte: new Date(Date.now() - 3_600_000) },
        },
      });
      if (recent >= MAX_SUBMISSIONS_PER_PHONE_PER_HOUR) {
        throw new AppError(
          429,
          'TOO_MANY_SUBMISSIONS',
          'We already have your enquiry. Our team will contact you soon.',
        );
      }
      const enquiryValue = await this.numbering.next(tx, qr.organizationId, 'qr_enquiry', 'all');
      const enquiryNumber = formatDocumentNumber('ENQ', 'all', enquiryValue);
      const ipHash = client.ip
        ? createHash('sha256').update(`${qr.organizationId}:${client.ip}`).digest('hex')
        : null;

      const previous = await tx.qrSubmission.findFirst({
        where: {
          organizationId: qr.organizationId,
          qrCodeId: qr.id,
          mobileE164: body.mobile,
          leadId: { not: null },
          createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
        },
        orderBy: { createdAt: 'desc' },
      });

      let leadId: string;
      if (previous?.leadId) {
        leadId = previous.leadId;
        await this.leads.activity(
          tx,
          actor,
          leadId,
          'system',
          `Repeat enquiry ${enquiryNumber} from the same QR code${body.message ? `: ${body.message}` : ''}`,
        );
        const lead = await tx.lead.findUniqueOrThrow({
          where: { id: leadId },
          select: { assignedToId: true, leadNumber: true },
        });
        await this.notifier.notify(tx, qr.organizationId, [lead.assignedToId], {
          type: 'qr.repeat_enquiry',
          title: `Repeat enquiry on lead ${lead.leadNumber}`,
          body: body.message ?? undefined,
          entityType: 'lead',
          entityId: leadId,
        });
      } else {
        const lead = await this.leads.insertLead(tx, actor, {
          source: 'qr',
          qrCodeId: qr.id,
          productId: qr.productId,
          contactName: body.name,
          companyName: body.companyName ?? null,
          mobileE164: body.mobile,
          whatsappE164: body.whatsappConsent ? body.mobile : null,
          email: body.email ?? null,
          city: body.city ?? null,
          quantity: body.quantity ?? null,
          requirement: body.message ?? null,
        });
        leadId = lead.id;
        await this.leads.activity(
          tx,
          actor,
          lead.id,
          'system',
          `Enquiry ${enquiryNumber} received via QR code "${qr.label}" (campaign: ${campaign.name})`,
          { enquiryNumber, qrCodeId: qr.id, campaignId: campaign.id },
        );
        const assignee = await this.chooseAssignee(tx, qr);
        if (assignee) {
          await this.leads.applyAssignment(tx, actor, lead, assignee.userId, assignee.method);
        } else {
          const assigners = await this.notifier.usersWithPermission(tx, qr.organizationId, 'lead.assign');
          await this.notifier.notify(tx, qr.organizationId, assigners, {
            type: 'qr.new_enquiry',
            title: `New QR enquiry ${lead.leadNumber} needs assignment`,
            body: `${body.name} via ${campaign.name}`,
            entityType: 'lead',
            entityId: lead.id,
          });
        }
        await this.audit.record(tx, actor, {
          action: 'lead.created_from_qr',
          entityType: 'lead',
          entityId: lead.id,
          after: lead,
        });
      }

      await tx.qrSubmission.create({
        data: {
          organizationId: qr.organizationId,
          qrCodeId: qr.id,
          leadId,
          enquiryNumber,
          name: body.name,
          mobileE164: body.mobile,
          email: body.email ?? null,
          companyName: body.companyName ?? null,
          city: body.city ?? null,
          message: body.message ?? null,
          quantity: body.quantity ?? null,
          whatsappConsent: body.whatsappConsent,
          isDuplicate: Boolean(previous),
          ipHash,
          userAgent: client.userAgent?.slice(0, 300),
        },
      });
      if (body.whatsappConsent) {
        await tx.contactConsent.create({
          data: {
            organizationId: qr.organizationId,
            contactValue: body.mobile,
            leadId,
            channel: 'whatsapp',
            status: 'opted_in',
            source: 'qr_form',
          },
        });
      }
      return {
        enquiryNumber,
        message:
          campaign.thankYouMessage ??
          'Thank you. Your enquiry has been received and our team will contact you soon.',
      };
    });
  }

  // ── Spam protection: signed form tokens ───────────────────────────────────

  private issueFormToken(code: string): string {
    const issuedAt = Date.now();
    return `${issuedAt}.${this.sign(code, issuedAt)}`;
  }

  /** The form must have been loaded from our page, at least a few seconds ago (bots post instantly). */
  private verifyFormToken(code: string, token: string): void {
    const [issuedAtText, signature] = token.split('.');
    const issuedAt = Number(issuedAtText);
    if (!signature || !Number.isFinite(issuedAt) || !safeEqual(signature, this.sign(code, issuedAt))) {
      throw badRequest('FORM_EXPIRED', 'Please reload the page and submit the form again');
    }
    const age = Date.now() - issuedAt;
    if (age > FORM_TOKEN_MAX_AGE_MS || age < -60_000) {
      throw badRequest('FORM_EXPIRED', 'Please reload the page and submit the form again');
    }
    if (age < this.minFillMs) {
      throw badRequest('SUBMISSION_REJECTED', 'The form was submitted too quickly; please try again');
    }
  }

  private sign(code: string, issuedAt: number): string {
    return createHmac('sha256', this.formKey).update(`${code}.${issuedAt}`).digest('base64url');
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Looks up a public code as the owner (the organisation is not known yet) and checks it is live. */
  private async activeCode(code: string) {
    const qr = await this.system.client.qrCode.findUnique({
      where: { code: code.toLowerCase() },
      include: {
        campaign: true,
        organization: {
          select: {
            id: true,
            name: true,
            status: true,
            timezone: true,
            settings: { select: { tradeName: true } },
          },
        },
      },
    });
    if (
      !qr ||
      !qr.isActive ||
      !qr.campaign.isActive ||
      qr.campaign.deletedAt ||
      qr.organization.status !== 'active'
    ) {
      throw notFound('QR code');
    }
    const today = dateOnly(localDate(new Date(), qr.organization.timezone));
    if (
      (qr.campaign.startsOn && today < qr.campaign.startsOn) ||
      (qr.campaign.endsOn && today > qr.campaign.endsOn)
    ) {
      throw notFound('QR code');
    }
    return qr;
  }

  private async chooseAssignee(
    tx: Tx,
    qr: { organizationId: string; assignmentMode: string; fixedAssigneeId: string | null },
  ): Promise<{ userId: string; method: 'fixed' | 'round_robin' } | null> {
    if (qr.assignmentMode === 'manual') {
      return null;
    }
    if (qr.assignmentMode === 'fixed' && qr.fixedAssigneeId) {
      const active = await tx.membership.findFirst({
        where: { organizationId: qr.organizationId, userId: qr.fixedAssigneeId, status: 'active' },
        select: { id: true },
      });
      if (active) {
        return { userId: qr.fixedAssigneeId, method: 'fixed' };
      }
    }
    const userId = await this.leads.pickRoundRobin(tx, qr.organizationId);
    return userId ? { userId, method: 'round_robin' } : null;
  }

  private async validateCodeSettings(
    tx: Tx,
    ctx: AuthContext,
    body: { assignmentMode?: string; fixedAssigneeId?: string | null; productId?: string | null },
  ) {
    if (body.productId) {
      const product = await tx.product.findFirst({
        where: { id: body.productId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!product) throw notFound('Product');
    }
    if (body.assignmentMode === 'fixed') {
      if (!body.fixedAssigneeId) {
        throw unprocessable(
          'ASSIGNEE_REQUIRED',
          'Choose the executive who receives every enquiry from this code',
        );
      }
      const member = await tx.membership.findFirst({
        where: { organizationId: ctx.organizationId, userId: body.fixedAssigneeId, status: 'active' },
      });
      if (!member) {
        throw unprocessable('INVALID_ASSIGNEE', 'The user is not an active member');
      }
    }
  }

  private async findCampaign(tx: Tx, ctx: AuthContext, id: string): Promise<QrCampaign> {
    const campaign = await tx.qrCampaign.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!campaign) {
      throw notFound('QR campaign');
    }
    return campaign;
  }

  private async findCode(tx: Tx, ctx: AuthContext, id: string) {
    const code = await tx.qrCode.findFirst({
      where: { id, organizationId: ctx.organizationId, campaign: { deletedAt: null } },
      include: codeInclude,
    });
    if (!code) {
      throw notFound('QR code');
    }
    return code;
  }

  /** Scans (page visits), submissions, unique enquiries, leads and won leads per campaign. */
  private async campaignStats(tx: Tx, ctx: AuthContext, campaignIds: string[]) {
    const result = new Map<string, CampaignStats>();
    if (campaignIds.length === 0) {
      return result;
    }
    const rows = await tx.$queryRaw<
      {
        campaign_id: string;
        scans: number;
        submissions: number;
        enquiries: number;
        leads: number;
        won: number;
      }[]
    >`
      SELECT c.id AS campaign_id,
        COALESCE((SELECT SUM(q.scan_count) FROM qr_codes q WHERE q.campaign_id = c.id), 0)::int AS scans,
        (SELECT COUNT(*) FROM qr_submissions s JOIN qr_codes q ON q.id = s.qr_code_id WHERE q.campaign_id = c.id)::int AS submissions,
        (SELECT COUNT(*) FROM qr_submissions s JOIN qr_codes q ON q.id = s.qr_code_id WHERE q.campaign_id = c.id AND NOT s.is_duplicate)::int AS enquiries,
        (SELECT COUNT(*) FROM leads l JOIN qr_codes q ON q.id = l.qr_code_id WHERE q.campaign_id = c.id AND l.deleted_at IS NULL)::int AS leads,
        (SELECT COUNT(*) FROM leads l JOIN qr_codes q ON q.id = l.qr_code_id WHERE q.campaign_id = c.id AND l.deleted_at IS NULL AND l.status = 'won')::int AS won
      FROM qr_campaigns c
      WHERE c.organization_id = ${ctx.organizationId}::uuid AND c.id = ANY(${campaignIds}::uuid[])`;
    for (const row of rows) {
      result.set(row.campaign_id, {
        scans: row.scans,
        submissions: row.submissions,
        enquiries: row.enquiries,
        leads: row.leads,
        won: row.won,
        conversionPercent: row.scans > 0 ? Math.round((1000 * row.enquiries) / row.scans) / 10 : null,
      });
    }
    return result;
  }
}
