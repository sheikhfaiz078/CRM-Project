import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { notFound } from '../../common/errors';
import { toE164 } from '../../common/india';
import type { AuthContext } from '../../common/request-context';
import { TenantDb } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';

const recordBody = z
  .object({
    channel: z.enum(['whatsapp', 'email']),
    contact: z.string().trim().min(3).max(254).describe('Phone number (WhatsApp) or e-mail address'),
    status: z.enum(['opted_in', 'opted_out']),
    note: z
      .string()
      .trim()
      .min(3)
      .max(300)
      .optional()
      .describe('How and when the contact gave it, e.g. "Agreed on a phone call on 28 Nov"'),
    leadId: z.uuid().optional(),
    customerId: z.uuid().optional(),
  })
  .transform((body, ctx) => {
    const contact = body.channel === 'whatsapp' ? toE164(body.contact) : body.contact.toLowerCase();
    if (!contact || (body.channel === 'email' && !z.email().safeParse(contact).success)) {
      ctx.addIssue({
        code: 'custom',
        path: ['contact'],
        message: `is not a valid ${body.channel === 'whatsapp' ? 'phone number' : 'e-mail address'}`,
      });
      return z.NEVER;
    }
    return { ...body, contact };
  });
const historyQuery = z.object({
  channel: z.enum(['whatsapp', 'email']),
  contact: z.string().trim().min(3).max(254),
});

/** Opt-in / opt-out records. The latest entry for a contact and channel decides. */
@ApiTags('Consent')
@Controller('consents')
export class ConsentsController {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('consent.manage')
  @ApiOperation({ summary: 'Current consent and history for a contact' })
  history(@Ctx() ctx: AuthContext, @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>) {
    const contact =
      query.channel === 'whatsapp' ? (toE164(query.contact) ?? query.contact) : query.contact.toLowerCase();
    return this.db.run(ctx.organizationId, async (tx) => {
      const records = await tx.contactConsent.findMany({
        where: { organizationId: ctx.organizationId, channel: query.channel, contactValue: contact },
        include: { recordedBy: { select: { id: true, name: true } } },
        orderBy: { recordedAt: 'desc' },
      });
      return { contact, channel: query.channel, current: records[0]?.status ?? 'unknown', history: records };
    });
  }

  @Post()
  @RequirePermission('consent.manage')
  @ApiOperation({ summary: 'Record an opt-in or opt-out given by the contact' })
  record(@Ctx() ctx: AuthContext, @Body({ schema: recordBody }) body: z.infer<typeof recordBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      if (
        body.leadId &&
        !(await tx.lead.findFirst({ where: { id: body.leadId, organizationId: ctx.organizationId } }))
      ) {
        throw notFound('Lead');
      }
      if (
        body.customerId &&
        !(await tx.customer.findFirst({ where: { id: body.customerId, organizationId: ctx.organizationId } }))
      ) {
        throw notFound('Customer');
      }
      const consent = await tx.contactConsent.create({
        data: {
          organizationId: ctx.organizationId,
          contactValue: body.contact,
          channel: body.channel,
          status: body.status,
          source: 'manual',
          note: body.note,
          leadId: body.leadId,
          customerId: body.customerId,
          recordedById: ctx.userId,
        },
      });
      await this.audit.record(tx, ctx, {
        action: `consent.${body.status}`,
        entityType: 'contact_consent',
        entityId: consent.id,
        after: consent,
      });
      return consent;
    });
  }
}
