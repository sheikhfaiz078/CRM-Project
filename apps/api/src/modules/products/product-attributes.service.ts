import { Injectable } from '@nestjs/common';
import type { Prisma, ProductAttributeDefinition } from '@crm/db';
import { z } from 'zod';
import { conflict, notFound, unprocessable } from '../../common/errors';
import type { AuthContext } from '../../common/request-context';
import { optionalText, text } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { AuditService } from '../core/audit.service';

export const attributeBody = z
  .object({
    key: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{0,39}$/, 'must start with a letter and use a-z, 0-9 and _ only'),
    label: text(80),
    type: z.enum(['text', 'number', 'select', 'boolean']),
    options: z.array(text(80)).max(50).default([]),
    unit: optionalText(30),
    isRequired: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
  })
  .refine((body) => body.type !== 'select' || body.options.length > 0, {
    message: 'a select attribute needs at least one option',
    path: ['options'],
  });
export const updateAttributeBody = z.object({
  label: text(80).optional(),
  options: z.array(text(80)).max(50).optional(),
  unit: optionalText(30),
  isRequired: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

/** A product's custom attribute values as sent by clients. */
export const customAttributesInput = z
  .record(z.string().max(40), z.union([z.string().max(500), z.number(), z.boolean(), z.null()]))
  .refine((record) => Object.keys(record).length <= 100, 'at most 100 attributes');
export type CustomAttributesInput = z.infer<typeof customAttributesInput>;
type AttributeValue = string | number | boolean;

/**
 * Checks values against the organisation's attribute definitions and returns the stored form
 * (numbers as numbers, booleans as booleans, empty values removed).
 */
export function normaliseAttributes(
  definitions: ProductAttributeDefinition[],
  current: Record<string, AttributeValue>,
  changes: CustomAttributesInput | undefined,
): Record<string, AttributeValue> {
  const byKey = new Map(definitions.map((d) => [d.key, d]));
  const result: Record<string, AttributeValue> = { ...current };
  const errors: { path: string; message: string }[] = [];
  for (const [key, raw] of Object.entries(changes ?? {})) {
    const definition = byKey.get(key);
    const path = `customAttributes.${key}`;
    if (!definition) {
      errors.push({ path, message: 'is not a defined product attribute' });
      continue;
    }
    if (raw === null || raw === '') {
      delete result[key];
      continue;
    }
    if (definition.type === 'number') {
      const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
      if (!Number.isFinite(value) || typeof raw === 'boolean') {
        errors.push({ path, message: 'must be a number' });
      } else {
        result[key] = value;
      }
    } else if (definition.type === 'boolean') {
      if (typeof raw === 'boolean') result[key] = raw;
      else if (raw === 'true' || raw === 'false') result[key] = raw === 'true';
      else errors.push({ path, message: 'must be true or false' });
    } else if (definition.type === 'select') {
      if (typeof raw !== 'string' || !definition.options.includes(raw)) {
        errors.push({ path, message: `must be one of: ${definition.options.join(', ')}` });
      } else {
        result[key] = raw;
      }
    } else {
      result[key] = String(raw).trim();
    }
  }
  for (const definition of definitions) {
    if (definition.isRequired && result[definition.key] === undefined) {
      errors.push({ path: `customAttributes.${definition.key}`, message: 'is required' });
    }
  }
  if (errors.length > 0) {
    throw unprocessable('INVALID_ATTRIBUTES', 'Some product attributes are not valid', errors);
  }
  return result;
}

/** JSON filter for "key:value" list filters on products. */
export function attributeFilters(
  definitions: ProductAttributeDefinition[],
  filters: string[] | undefined,
): Prisma.ProductWhereInput[] {
  if (!filters?.length) return [];
  const byKey = new Map(definitions.map((d) => [d.key, d]));
  return filters.map((filter) => {
    const separator = filter.indexOf(':');
    const key = filter.slice(0, separator);
    const raw = filter.slice(separator + 1);
    const definition = byKey.get(key);
    if (!definition) {
      throw unprocessable('INVALID_ATTRIBUTES', `Unknown product attribute "${key}"`, [
        { path: 'attributes', message: `"${key}" is not a defined attribute` },
      ]);
    }
    const value: AttributeValue =
      definition.type === 'number' ? Number(raw) : definition.type === 'boolean' ? raw === 'true' : raw;
    return { customAttributes: { path: [key], equals: value } };
  });
}

@Injectable()
export class ProductAttributesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  definitions(tx: Tx, organizationId: string) {
    return tx.productAttributeDefinition.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
  }

  list(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, (tx) => this.definitions(tx, ctx.organizationId));
  }

  create(ctx: AuthContext, body: z.infer<typeof attributeBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const existing = await tx.productAttributeDefinition.findUnique({
        where: { organizationId_key: { organizationId: ctx.organizationId, key: body.key } },
      });
      if (existing) {
        throw conflict('DUPLICATE_ATTRIBUTE', `An attribute with key "${body.key}" already exists`);
      }
      const created = await tx.productAttributeDefinition.create({
        data: { ...body, organizationId: ctx.organizationId },
      });
      await this.audit.record(tx, ctx, {
        action: 'product_attribute.created',
        entityType: 'product_attribute',
        entityId: created.id,
        after: created,
      });
      return created;
    });
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateAttributeBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      if (before.type === 'select' && body.options !== undefined && body.options.length === 0) {
        throw unprocessable('INVALID_OPTIONS', 'A select attribute needs at least one option');
      }
      const after = await tx.productAttributeDefinition.update({ where: { id }, data: body });
      await this.audit.record(tx, ctx, {
        action: 'product_attribute.updated',
        entityType: 'product_attribute',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  /** Deletes the definition and removes its value from every product. */
  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      await tx.$executeRaw`
        UPDATE products SET custom_attributes = custom_attributes - ${before.key}
        WHERE organization_id = ${ctx.organizationId}::uuid AND custom_attributes ? ${before.key}`;
      await tx.productAttributeDefinition.delete({ where: { id } });
      await this.audit.record(tx, ctx, {
        action: 'product_attribute.deleted',
        entityType: 'product_attribute',
        entityId: id,
        before,
      });
    });
  }

  private async find(tx: Tx, ctx: AuthContext, id: string) {
    const definition = await tx.productAttributeDefinition.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!definition) {
      throw notFound('Product attribute');
    }
    return definition;
  }
}
