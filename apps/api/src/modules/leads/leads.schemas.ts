import { z } from 'zod';
import { phoneE164 } from '../../common/india';
import { pagination, sortParam } from '../../common/pagination';
import {
  email,
  isoDate,
  money,
  optionalText,
  quantity,
  queryBoolean,
  queryList,
  stateCode,
  text,
} from '../../common/schemas';

export const LEAD_STATUSES = [
  'new',
  'assigned',
  'contacted',
  'interested',
  'follow_up',
  'quotation_sent',
  'negotiation',
  'won',
  'lost',
] as const;
export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
const MANUAL_SOURCES = ['manual', 'website', 'whatsapp', 'referral', 'import', 'other'] as const;

const leadFields = z.object({
  contactName: text(120),
  companyName: optionalText(200),
  mobile: phoneE164.nullish(),
  whatsapp: phoneE164.nullish(),
  email: email.nullish(),
  city: optionalText(100),
  stateCode: stateCode.nullish(),
  productId: z.uuid().nullish(),
  quantity: quantity.nullish(),
  estimatedValue: money.nullish(),
  requirement: optionalText(2000),
  priority: z.enum(PRIORITIES).default('medium'),
  customerId: z.uuid().nullish(),
});

export const createLeadBody = leadFields
  .extend({
    source: z.enum(MANUAL_SOURCES).default('manual'),
    assignedToId: z
      .uuid()
      .nullish()
      .describe('Requires lead.assign; defaults to yourself if you can receive leads'),
    allowDuplicate: z
      .boolean()
      .default(false)
      .describe('Create even if an open lead has the same mobile or e-mail'),
  })
  .refine((body) => body.mobile || body.email, { message: 'mobile or email is required', path: ['mobile'] });

export const updateLeadBody = leadFields.partial();

export const listLeadsQuery = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().describe('Search number, name, company, mobile or e-mail'),
  status: queryList(z.enum(LEAD_STATUSES)).optional().describe('Comma-separated statuses'),
  priority: queryList(z.enum(PRIORITIES)).optional(),
  source: queryList(z.enum(['qr', ...MANUAL_SOURCES])).optional(),
  assignedToId: z.uuid().optional(),
  unassigned: queryBoolean.optional(),
  qrCampaignId: z.uuid().optional(),
  qrCodeId: z.uuid().optional(),
  productId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  createdFrom: isoDate.optional(),
  createdTo: isoDate.optional().describe('Inclusive'),
  followUpDueBefore: z.iso.datetime({ offset: true }).optional(),
  sort: sortParam(
    ['createdAt', 'updatedAt', 'leadNumber', 'contactName', 'priority', 'status', 'nextFollowUpAt'],
    '-createdAt',
  ),
});

export const statusBody = z
  .object({
    status: z.enum(LEAD_STATUSES).exclude(['new']),
    lostReason: optionalText(500),
    note: optionalText(2000),
  })
  .refine((body) => body.status !== 'lost' || body.lostReason, {
    message: 'a reason is required when marking a lead as lost',
    path: ['lostReason'],
  });

export const assignBody = z.object({ userId: z.uuid(), note: optionalText(500) });
export const bulkAssignBody = z.object({ leadIds: z.array(z.uuid()).min(1).max(200), userId: z.uuid() });
const transferFields = {
  toUserId: z.uuid(),
  reason: z.string().trim().min(10, 'give a reason of at least 10 characters').max(1000),
  remarks: optionalText(1000).describe('Optional notes kept with the transfer record'),
  transferFollowUps: z.boolean().default(true).describe('Move pending follow-ups to the new executive'),
};
export const transferBody = z.object(transferFields);
export const bulkTransferBody = z.object({
  ...transferFields,
  leadIds: z.array(z.uuid()).min(1).max(200),
  fromUserId: z
    .uuid()
    .optional()
    .describe(
      'Only transfer if each lead is still owned by this executive (guards against changes meanwhile)',
    ),
});
export const activityBody = z.object({
  type: z.enum(['note', 'call', 'email', 'whatsapp', 'meeting']),
  summary: text(2000),
});
export const convertBody = z.object({
  customerId: z.uuid().optional().describe('Link to an existing customer instead of creating one'),
  allowDuplicate: z.boolean().default(false),
});
export const historyQuery = z.object({
  ...pagination,
  leadId: z.uuid().optional(),
  userId: z.uuid().optional().describe('Transfers from or to this executive'),
  q: z.string().trim().max(100).optional().describe('Lead number, contact or company'),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
