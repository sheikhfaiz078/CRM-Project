import { Injectable } from '@nestjs/common';
import type { Prisma, Product } from '@crm/db';
import { z } from 'zod';
import { conflict, notFound, unprocessable } from '../../common/errors';
import { hsnCode } from '../../common/india';
import { pageArgs, pagination, sortParam, toOrderBy, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { money, optionalText, queryBoolean, rate, text } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { ScopeService } from '../access/scope.service';
import { AuditService } from '../core/audit.service';

const gstRate = rate.refine((value) => Number(value) <= 40, 'GST rate cannot exceed 40%');

export const specificationBody = z.object({
  attribute: text(100),
  value: text(500),
  unit: optionalText(30),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export const productBody = z.object({
  sku: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[A-Za-z0-9._/-]+$/, 'may contain letters, digits and . _ / - only'),
  name: text(200),
  description: optionalText(5000),
  categoryId: z.uuid().nullish(),
  unit: z.string().trim().min(1).max(20).default('nos'),
  sellingPrice: money,
  purchasePrice: money.nullish(),
  gstRate,
  cessRate: rate.default('0'),
  hsnCode: hsnCode.nullish(),
  stockQuantity: z
    .union([z.number(), z.string()])
    .transform(String)
    .refine((v) => /^-?\d{1,9}(\.\d{1,3})?$/.test(v), 'must be a quantity with at most 3 decimals')
    .nullish(),
  isActive: z.boolean().default(true),
  specifications: z.array(specificationBody).max(100).optional(),
});
export const updateProductBody = productBody.omit({ specifications: true }).partial();
export const listProductsQuery = z.object({
  ...pagination,
  q: z.string().trim().max(100).optional().describe('Search name, SKU or HSN code'),
  categoryId: z.uuid().optional(),
  isActive: queryBoolean.optional(),
  minPrice: money.optional(),
  maxPrice: money.optional(),
  sort: sortParam(['name', 'sku', 'sellingPrice', 'createdAt', 'updatedAt'], 'name'),
});
export const categoryBody = z.object({ name: text(120), parentId: z.uuid().nullish() });

/** Purchase price is confidential: only returned with product.cost.read. */
export function presentProduct<T extends Pick<Product, 'purchasePrice'>>(ctx: AuthContext, product: T) {
  if (ctx.permissions.has('product.cost.read')) {
    return product;
  }
  const { purchasePrice: _hidden, ...rest } = product;
  return rest;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly scopes: ScopeService,
  ) {}

  // ── Categories ────────────────────────────────────────────────────────────

  listCategories(ctx: AuthContext) {
    return this.db.run(ctx.organizationId, (tx) =>
      tx.productCategory.findMany({
        where: { organizationId: ctx.organizationId, deletedAt: null },
        include: { _count: { select: { products: { where: { deletedAt: null } } } } },
        orderBy: { name: 'asc' },
      }),
    );
  }

  createCategory(ctx: AuthContext, body: z.infer<typeof categoryBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      if (body.parentId) {
        await this.findCategory(tx, ctx, body.parentId);
      }
      const category = await tx.productCategory.create({
        data: { organizationId: ctx.organizationId, name: body.name, parentId: body.parentId ?? null },
      });
      await this.audit.record(tx, ctx, {
        action: 'product_category.created',
        entityType: 'product_category',
        entityId: category.id,
        after: category,
      });
      return category;
    });
  }

  updateCategory(ctx: AuthContext, id: string, body: Partial<z.infer<typeof categoryBody>>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findCategory(tx, ctx, id);
      if (body.parentId) {
        await this.findCategory(tx, ctx, body.parentId);
        if (body.parentId === id || (await this.isDescendant(tx, ctx, body.parentId, id))) {
          throw unprocessable('INVALID_PARENT', 'A category cannot be placed inside itself');
        }
      }
      const after = await tx.productCategory.update({
        where: { id },
        data: { name: body.name, parentId: body.parentId },
      });
      await this.audit.record(tx, ctx, {
        action: 'product_category.updated',
        entityType: 'product_category',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  removeCategory(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findCategory(tx, ctx, id);
      const [children, products] = await Promise.all([
        tx.productCategory.count({ where: { parentId: id, deletedAt: null } }),
        tx.product.count({ where: { categoryId: id, deletedAt: null } }),
      ]);
      if (children > 0 || products > 0) {
        throw conflict('CATEGORY_IN_USE', 'Move or delete its subcategories and products first');
      }
      await tx.productCategory.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, ctx, {
        action: 'product_category.deleted',
        entityType: 'product_category',
        entityId: id,
        before,
      });
    });
  }

  // ── Products ──────────────────────────────────────────────────────────────

  list(ctx: AuthContext, query: z.infer<typeof listProductsQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const sort = query.sort.filter((s) => s.field !== 'purchasePrice');
      const where: Prisma.ProductWhereInput = {
        organizationId: ctx.organizationId,
        deletedAt: null,
        categoryId: query.categoryId,
        isActive: query.isActive,
        sellingPrice: { gte: query.minPrice, lte: query.maxPrice },
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { sku: { contains: query.q, mode: 'insensitive' } },
                { hsnCode: { startsWith: query.q } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.product.findMany({
          where,
          include: { category: { select: { id: true, name: true } } },
          orderBy: toOrderBy(sort),
          ...pageArgs(query),
        }),
        tx.product.count({ where }),
      ]);
      return toPage(
        rows.map((row) => presentProduct(ctx, row)),
        total,
        query,
      );
    });
  }

  get(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) =>
      presentProduct(ctx, await this.findProduct(tx, ctx, id, true)),
    );
  }

  create(ctx: AuthContext, body: z.infer<typeof productBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      if (body.categoryId) {
        await this.findCategory(tx, ctx, body.categoryId);
      }
      await this.assertSkuFree(tx, ctx, body.sku);
      const { specifications, ...data } = body;
      const product = await tx.product.create({
        data: {
          ...data,
          organizationId: ctx.organizationId,
          createdById: ctx.userId,
          specifications: specifications?.length
            ? { create: specifications.map((spec) => ({ ...spec, organizationId: ctx.organizationId })) }
            : undefined,
        },
        include: {
          category: { select: { id: true, name: true } },
          specifications: { orderBy: { sortOrder: 'asc' } },
        },
      });
      await this.audit.record(tx, ctx, {
        action: 'product.created',
        entityType: 'product',
        entityId: product.id,
        after: product,
      });
      return presentProduct(ctx, product);
    });
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updateProductBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findProduct(tx, ctx, id, false);
      if (body.categoryId) {
        await this.findCategory(tx, ctx, body.categoryId);
      }
      if (body.sku && body.sku !== before.sku) {
        await this.assertSkuFree(tx, ctx, body.sku);
      }
      if (body.purchasePrice !== undefined && !this.scopes.has(ctx, 'product.cost.read')) {
        throw unprocessable(
          'COST_PERMISSION_REQUIRED',
          'Changing the purchase price requires product.cost.read',
        );
      }
      const after = await tx.product.update({
        where: { id },
        data: body,
        include: {
          category: { select: { id: true, name: true } },
          specifications: { orderBy: { sortOrder: 'asc' } },
        },
      });
      await this.audit.record(tx, ctx, {
        action: 'product.updated',
        entityType: 'product',
        entityId: id,
        before,
        after,
      });
      return presentProduct(ctx, after);
    });
  }

  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findProduct(tx, ctx, id, false);
      // Soft delete: documents keep their own snapshot of the product.
      await tx.product.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await this.audit.record(tx, ctx, {
        action: 'product.deleted',
        entityType: 'product',
        entityId: id,
        before,
      });
    });
  }

  // ── Specifications ────────────────────────────────────────────────────────

  listSpecifications(ctx: AuthContext, productId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findProduct(tx, ctx, productId, false);
      return tx.productSpecification.findMany({
        where: { productId },
        orderBy: [{ sortOrder: 'asc' }, { attribute: 'asc' }],
      });
    });
  }

  replaceSpecifications(ctx: AuthContext, productId: string, specs: z.infer<typeof specificationBody>[]) {
    const names = specs.map((spec) => spec.attribute.toLowerCase());
    if (new Set(names).size !== names.length) {
      throw unprocessable('DUPLICATE_ATTRIBUTE', 'Each attribute can appear only once');
    }
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findProduct(tx, ctx, productId, false);
      const before = await tx.productSpecification.findMany({ where: { productId } });
      await tx.productSpecification.deleteMany({ where: { productId } });
      await tx.productSpecification.createMany({
        data: specs.map((spec) => ({ ...spec, productId, organizationId: ctx.organizationId })),
      });
      const after = await tx.productSpecification.findMany({
        where: { productId },
        orderBy: [{ sortOrder: 'asc' }, { attribute: 'asc' }],
      });
      await this.audit.record(tx, ctx, {
        action: 'product.specifications_replaced',
        entityType: 'product',
        entityId: productId,
        before,
        after,
      });
      return after;
    });
  }

  addSpecification(ctx: AuthContext, productId: string, spec: z.infer<typeof specificationBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findProduct(tx, ctx, productId, false);
      const created = await tx.productSpecification.create({
        data: { ...spec, productId, organizationId: ctx.organizationId },
      });
      await this.audit.record(tx, ctx, {
        action: 'product.specification_added',
        entityType: 'product',
        entityId: productId,
        after: created,
      });
      return created;
    });
  }

  updateSpecification(
    ctx: AuthContext,
    productId: string,
    specId: string,
    spec: Partial<z.infer<typeof specificationBody>>,
  ) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findSpecification(tx, ctx, productId, specId);
      const after = await tx.productSpecification.update({ where: { id: specId }, data: spec });
      await this.audit.record(tx, ctx, {
        action: 'product.specification_updated',
        entityType: 'product',
        entityId: productId,
        before,
        after,
      });
      return after;
    });
  }

  removeSpecification(ctx: AuthContext, productId: string, specId: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.findSpecification(tx, ctx, productId, specId);
      await tx.productSpecification.delete({ where: { id: specId } });
      await this.audit.record(tx, ctx, {
        action: 'product.specification_removed',
        entityType: 'product',
        entityId: productId,
        before,
      });
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  async findProduct(tx: Tx, ctx: AuthContext, id: string, withDetails: boolean) {
    const product = await tx.product.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
      include: withDetails
        ? {
            category: { select: { id: true, name: true } },
            specifications: { orderBy: { sortOrder: 'asc' } },
          }
        : undefined,
    });
    if (!product) {
      throw notFound('Product');
    }
    return product;
  }

  private async findCategory(tx: Tx, ctx: AuthContext, id: string) {
    const category = await tx.productCategory.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!category) {
      throw notFound('Product category');
    }
    return category;
  }

  private async findSpecification(tx: Tx, ctx: AuthContext, productId: string, specId: string) {
    await this.findProduct(tx, ctx, productId, false);
    const spec = await tx.productSpecification.findFirst({
      where: { id: specId, productId, organizationId: ctx.organizationId },
    });
    if (!spec) {
      throw notFound('Specification');
    }
    return spec;
  }

  private async assertSkuFree(tx: Tx, ctx: AuthContext, sku: string) {
    const existing = await tx.product.findUnique({
      where: { organizationId_sku: { organizationId: ctx.organizationId, sku } },
      select: { id: true },
    });
    if (existing) {
      throw conflict('DUPLICATE_SKU', `SKU ${sku} is already used`, { productId: existing.id });
    }
  }

  /** True when `candidate` is inside the subtree of `rootId`. */
  private async isDescendant(tx: Tx, ctx: AuthContext, candidate: string, rootId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ found: boolean }[]>`
      WITH RECURSIVE tree AS (
        SELECT id FROM product_categories WHERE parent_id = ${rootId}::uuid AND organization_id = ${ctx.organizationId}::uuid
        UNION
        SELECT c.id FROM product_categories c JOIN tree t ON c.parent_id = t.id
      )
      SELECT EXISTS (SELECT 1 FROM tree WHERE id = ${candidate}::uuid) AS found`;
    return rows[0]?.found === true;
  }
}
