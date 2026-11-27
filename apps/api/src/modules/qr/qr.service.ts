import { createHash, randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@crm/db';
import QRCode from 'qrcode';
import { z } from 'zod';
import { dateOnly, localDate } from '../../common/dates';
import { badRequest, notFound, unprocessable } from '../../common/errors';
import { phoneE164 } from '../../common/india';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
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

export const campaignBody = z
  .object({
    name: text(150),
    description: optionalText(1000),
    channel: z.enum(CHANNELS).default('other'),
    startsOn: isoDate.nullish(),
    endsOn: isoDate.nullish(),
    isActive: z.boolean().default(true),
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
});
export const codeBody = z.object({
  label: text(150),
  productId: z.uuid().nullish(),
  assignmentMode: z.enum(['manual', 'fixed', 'round_robin']).default('round_robin'),
  fixedAssigneeId: z.uuid().nullish(),
  isActive: z.boolean().default(true),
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
export const publicSubmissionBody = z.object({
  name: text(120),
  mobile: phoneE164,
  email: email.nullish(),
  companyName: optionalText(200),
  city: optionalText(100),
  message: optionalText(2000),
  quantity: quantity.nullish(),
  whatsappConsent: z.boolean().default(false).describe('True only when the person ticked the opt-in box'),
  website: z.string().max(200).optional().describe('Honeypot: must be left empty (hidden field)'),
});

function newCode(): string {
  return Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

@Injectable()
export class QrService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: TenantDb,
    private readonly system: SystemDb,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly numbering: NumberingService,
    private readonly leads: LeadsService,
  ) {}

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
        rows.map((row) => ({ ...row, ...(stats.get(row.id) ?? { scans: 0, submissions: 0, leads: 0 }) })),
        total,
        query,
      );
    });
  }

  getCampaign(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const campaign = await this.findCampaign(tx, ctx, id);
      const stats = await this.campaignStats(tx, ctx, [id]);
      return { ...campaign, ...(stats.get(id) ?? { scans: 0, submissions: 0, leads: 0 }) };
    });
  }

  createCampaign(ctx: AuthContext, body: z.infer<typeof campaignBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const campaign = await tx.qrCampaign.create({
        data: {
          organizationId: ctx.organizationId,
          name: body.name,
          description: body.description,
          channel: body.channel,
          startsOn: body.startsOn ? dateOnly(body.startsOn) : null,
          endsOn: body.endsOn ? dateOnly(body.endsOn) : null,
          isActive: body.isActive,
          createdById: ctx.userId,
        },
      });
      await this.audit.record(tx, ctx, {
        action: 'qr_campaign.created',
        entityType: 'qr_campaign',
        entityId: campaign.id,
        after: campaign,
      });
      return campaign;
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
      const after = await tx.qrCampaign.update({
        where: { id },
        data: {
          name: body.name,
          description: body.description,
          channel: body.channel,
          isActive: body.isActive,
          startsOn,
          endsOn,
        },
      });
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
      await this.audit.record(tx, ctx, {
        action: 'qr_code.created',
        entityType: 'qr_code',
        entityId: created.id,
        after: created,
      });
      return { ...created, publicUrl: this.publicUrl(created.code) };
    });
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

  // ── Public enquiry form ───────────────────────────────────────────────────

  /** Form details for /q/{code}. Counts the scan. Only organisation and product names are exposed. */
  async publicForm(code: string) {
    const qr = await this.activeCode(code);
    await this.system.client.qrCode.update({ where: { id: qr.id }, data: { scanCount: { increment: 1 } } });
    return {
      code: qr.code,
      organizationName: qr.organization.settings?.tradeName ?? qr.organization.name,
      campaignName: qr.campaign.name,
      product: qr.product ? { name: qr.product.name } : null,
    };
  }

  async submit(
    code: string,
    body: z.infer<typeof publicSubmissionBody>,
    client: { ip?: string; userAgent?: string },
  ) {
    if (body.website) {
      throw badRequest('SUBMISSION_REJECTED', 'The form could not be submitted');
    }
    const qr = await this.activeCode(code);
    const actor: SystemActor = {
      organizationId: qr.organizationId,
      ip: client.ip,
      userAgent: client.userAgent,
    };
    return this.db.run(qr.organizationId, async (tx) => {
      // One submission at a time per phone number, so duplicates are detected reliably.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`enquiry:${qr.organizationId}:${body.mobile}`}))`;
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
          `Enquiry ${enquiryNumber} received via QR code "${qr.label}" (${qr.campaign.name})`,
        );
        const assignee = await this.chooseAssignee(tx, qr);
        if (assignee) {
          await this.leads.applyAssignment(tx, actor, lead, assignee.userId, assignee.method);
        } else {
          const assigners = await this.notifier.usersWithPermission(tx, qr.organizationId, 'lead.assign');
          await this.notifier.notify(tx, qr.organizationId, assigners, {
            type: 'qr.new_enquiry',
            title: `New QR enquiry ${lead.leadNumber} needs assignment`,
            body: `${body.name} via ${qr.campaign.name}`,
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
        message: 'Thank you. Your enquiry has been received and our team will contact you soon.',
      };
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Looks up a public code as the owner (the organisation is not known yet) and checks it is live. */
  private async activeCode(code: string) {
    const qr = await this.system.client.qrCode.findUnique({
      where: { code: code.toLowerCase() },
      include: {
        campaign: true,
        product: { select: { id: true, name: true, deletedAt: true } },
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
    return { ...qr, product: qr.product?.deletedAt ? null : qr.product };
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

  private async findCampaign(tx: Tx, ctx: AuthContext, id: string) {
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

  private async campaignStats(tx: Tx, ctx: AuthContext, campaignIds: string[]) {
    const result = new Map<string, { scans: number; submissions: number; leads: number }>();
    if (campaignIds.length === 0) {
      return result;
    }
    const rows = await tx.$queryRaw<
      { campaign_id: string; scans: bigint; submissions: bigint; leads: bigint }[]
    >`
      SELECT c.campaign_id,
             COALESCE(SUM(c.scan_count), 0) AS scans,
             (SELECT COUNT(*) FROM qr_submissions s JOIN qr_codes q ON q.id = s.qr_code_id WHERE q.campaign_id = c.campaign_id) AS submissions,
             (SELECT COUNT(*) FROM leads l JOIN qr_codes q ON q.id = l.qr_code_id WHERE q.campaign_id = c.campaign_id AND l.deleted_at IS NULL) AS leads
      FROM qr_codes c
      WHERE c.organization_id = ${ctx.organizationId}::uuid AND c.campaign_id = ANY(${campaignIds}::uuid[])
      GROUP BY c.campaign_id`;
    for (const row of rows) {
      result.set(row.campaign_id, {
        scans: Number(row.scans),
        submissions: Number(row.submissions),
        leads: Number(row.leads),
      });
    }
    return result;
  }
}

const codeInclude = {
  product: { select: { id: true, name: true, sku: true } },
  fixedAssignee: { select: { id: true, name: true } },
  campaign: { select: { id: true, name: true } },
  _count: { select: { submissions: true, leads: true } },
} satisfies Prisma.QrCodeInclude;
