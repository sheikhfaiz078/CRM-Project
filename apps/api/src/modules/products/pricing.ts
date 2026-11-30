import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, type Customer, type Product, type ProductPriceRule } from '@crm/db';
import { z } from 'zod';
import { localDate } from '../../common/dates';
import { notFound, unprocessable } from '../../common/errors';
import { pageArgs, pagination, toPage } from '../../common/pagination';
import type { AuthContext } from '../../common/request-context';
import { idParam, isoDate, money, quantity, queryBoolean, rate, text } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { AuditService } from '../core/audit.service';

const CUSTOMER_TYPES = ['b2b', 'b2c', 'dealer', 'institution', 'government'] as const;

const ruleFields = {
  name: text(120).describe('Shown to executives as the reason for the price, e.g. "Dealer price"'),
  productId: z.uuid().nullish().describe('One product; leave out for a category or for all products'),
  categoryId: z.uuid().nullish().describe('Every product in this category and its subcategories'),
  customerId: z.uuid().nullish().describe('One customer; leave out for a customer type or everyone'),
  customerType: z.enum(CUSTOMER_TYPES).nullish(),
  minQuantity: quantity.default('1'),
  maxQuantity: quantity.nullish().describe('Inclusive; leave out for no upper limit'),
  price: money.nullish().describe('Fixed unit price (before GST)'),
  discountPercent: rate.nullish().describe('Percentage off the list price'),
  isPromotion: z.boolean().default(false),
  startsOn: isoDate.nullish(),
  endsOn: isoDate.nullish(),
  isActive: z.boolean().default(true),
};

type RuleInput = {
  productId?: string | null;
  categoryId?: string | null;
  customerId?: string | null;
  customerType?: string | null;
  minQuantity?: string;
  maxQuantity?: string | null;
  price?: string | null;
  discountPercent?: string | null;
  startsOn?: string | null;
  endsOn?: string | null;
};

/** The same checks as the database constraints, with messages people can act on. */
function ruleProblems(rule: RuleInput): { path: string; message: string }[] {
  const problems: { path: string; message: string }[] = [];
  const hasPrice = rule.price !== null && rule.price !== undefined;
  const hasDiscount = rule.discountPercent !== null && rule.discountPercent !== undefined;
  if (hasPrice === hasDiscount) {
    problems.push({ path: 'price', message: 'give either a fixed price or a discount percentage, not both' });
  }
  if (hasDiscount && (Number(rule.discountPercent) <= 0 || Number(rule.discountPercent) > 100)) {
    problems.push({ path: 'discountPercent', message: 'must be more than 0 and at most 100' });
  }
  if (rule.productId && rule.categoryId) {
    problems.push({ path: 'categoryId', message: 'a rule is for one product or one category, not both' });
  }
  if (rule.customerId && rule.customerType) {
    problems.push({
      path: 'customerType',
      message: 'a rule is for one customer or one customer type, not both',
    });
  }
  if (rule.minQuantity !== undefined && Number(rule.minQuantity) <= 0) {
    problems.push({ path: 'minQuantity', message: 'must be more than 0' });
  }
  if (rule.maxQuantity && Number(rule.maxQuantity) < Number(rule.minQuantity ?? '1')) {
    problems.push({ path: 'maxQuantity', message: 'must be at least the minimum quantity' });
  }
  if (rule.startsOn && rule.endsOn && rule.endsOn < rule.startsOn) {
    problems.push({ path: 'endsOn', message: 'must be on or after the start date' });
  }
  return problems;
}

export const priceRuleBody = z.object(ruleFields);
export const updatePriceRuleBody = z.object(ruleFields).partial();
export const listPriceRulesQuery = z.object({
  ...pagination,
  productId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  active: queryBoolean.optional().describe('true: active and current; false: inactive or expired'),
});
export const resolvePriceQuery = z.object({
  productId: z.uuid(),
  customerId: z.uuid().optional(),
  quantity: quantity.default('1'),
  date: isoDate.optional().describe('Defaults to today in the organisation time zone'),
});
const historyQuery = z.object({ productId: z.uuid().optional(), ...pagination });

const ruleInclude = {
  product: { select: { id: true, name: true, sku: true } },
  category: { select: { id: true, name: true } },
  customer: { select: { id: true, name: true, customerNumber: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.ProductPriceRuleInclude;

export interface ResolvedPrice {
  productId: string;
  listPrice: string;
  unitPrice: string;
  /** Percentage below the list price (0 when the list price applies). */
  discountPercent: string;
  rule: { id: string; name: string; isPromotion: boolean } | null;
  reason: string;
  minSellingPrice: string | null;
  maxSellingPrice: string | null;
  gstRate: string;
}

const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;

/**
 * Pricing rules and the price an executive should quote. The lowest applicable price wins (rules
 * do not stack); a rule applies when its product or category, customer or customer type, quantity
 * band and dates all match. Issued documents are never repriced: prices are copied onto lines.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: AuthContext, query: z.infer<typeof listPriceRulesQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const today = localDate(new Date(), ctx.timezone);
      const current: Prisma.ProductPriceRuleWhereInput = {
        isActive: true,
        AND: [
          { OR: [{ startsOn: null }, { startsOn: { lte: new Date(today) } }] },
          { OR: [{ endsOn: null }, { endsOn: { gte: new Date(today) } }] },
        ],
      };
      const where: Prisma.ProductPriceRuleWhereInput = {
        organizationId: ctx.organizationId,
        productId: query.productId,
        categoryId: query.categoryId,
        customerId: query.customerId,
        ...(query.active === true ? current : query.active === false ? { NOT: current } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.productPriceRule.findMany({
          where,
          include: ruleInclude,
          orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
          ...pageArgs(query),
        }),
        tx.productPriceRule.count({ where }),
      ]);
      return toPage(rows, total, query);
    });
  }

  create(ctx: AuthContext, body: z.infer<typeof priceRuleBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.check(tx, ctx, body);
      const rule = await tx.productPriceRule.create({
        data: {
          ...this.columns(body),
          name: body.name,
          organizationId: ctx.organizationId,
          createdById: ctx.userId,
        },
        include: ruleInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'price_rule.created',
        entityType: 'price_rule',
        entityId: rule.id,
        after: rule,
      });
      return rule;
    });
  }

  update(ctx: AuthContext, id: string, body: z.infer<typeof updatePriceRuleBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      const merged = { ...this.inputOf(before), ...body };
      await this.check(tx, ctx, merged);
      const after = await tx.productPriceRule.update({
        where: { id },
        data: this.columns(body),
        include: ruleInclude,
      });
      await this.audit.record(tx, ctx, {
        action: 'price_rule.updated',
        entityType: 'price_rule',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  remove(ctx: AuthContext, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, id);
      await tx.productPriceRule.delete({ where: { id } });
      // The audit entry keeps the full rule, so pricing history survives the deletion.
      await this.audit.record(tx, ctx, {
        action: 'price_rule.deleted',
        entityType: 'price_rule',
        entityId: id,
        before,
      });
    });
  }

  resolve(ctx: AuthContext, query: z.infer<typeof resolvePriceQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: query.productId, organizationId: ctx.organizationId, deletedAt: null },
      });
      if (!product) throw notFound('Product');
      const customer = query.customerId
        ? await tx.customer.findFirst({
            where: { id: query.customerId, organizationId: ctx.organizationId, deletedAt: null },
          })
        : null;
      if (query.customerId && !customer) throw notFound('Customer');
      const [price] = await this.resolveLines(
        tx,
        ctx.organizationId,
        customer,
        [{ product, quantity: query.quantity }],
        query.date ?? localDate(new Date(), ctx.timezone),
      );
      return price;
    });
  }

  /** Best price for each line, with one query for all rules involved. */
  async resolveLines(
    tx: Tx,
    organizationId: string,
    customer: Pick<Customer, 'id' | 'customerType'> | null,
    lines: { product: Product; quantity: string }[],
    date: string,
  ): Promise<ResolvedPrice[]> {
    if (lines.length === 0) return [];
    const categories = await tx.productCategory.findMany({
      where: { organizationId },
      select: { id: true, parentId: true },
    });
    const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));
    const ancestors = (categoryId: string | null) => {
      const chain: string[] = [];
      let current = categoryId;
      while (current && !chain.includes(current)) {
        chain.push(current);
        current = parentOf.get(current) ?? null;
      }
      return chain;
    };
    const day = new Date(date);
    const rules = await tx.productPriceRule.findMany({
      where: {
        organizationId,
        isActive: true,
        AND: [
          { OR: [{ startsOn: null }, { startsOn: { lte: day } }] },
          { OR: [{ endsOn: null }, { endsOn: { gte: day } }] },
          {
            OR: [
              { customerId: null, customerType: null },
              ...(customer ? [{ customerId: customer.id }, { customerType: customer.customerType }] : []),
            ],
          },
          {
            OR: [
              { productId: { in: lines.map((line) => line.product.id) } },
              { categoryId: { in: lines.flatMap((line) => ancestors(line.product.categoryId)) } },
              { productId: null, categoryId: null },
            ],
          },
        ],
      },
    });

    return lines.map(({ product, quantity: qty }) => {
      const list = new Prisma.Decimal(product.sellingPrice);
      const amount = new Prisma.Decimal(qty);
      const productCategories = ancestors(product.categoryId);
      const applicable = rules.filter(
        (rule) =>
          (rule.productId
            ? rule.productId === product.id
            : rule.categoryId
              ? productCategories.includes(rule.categoryId)
              : true) &&
          amount.gte(rule.minQuantity) &&
          (rule.maxQuantity === null || amount.lte(rule.maxQuantity)),
      );
      let best: { rule: ProductPriceRule; price: Prisma.Decimal; score: number } | null = null;
      for (const rule of applicable) {
        const price = rule.price
          ? new Prisma.Decimal(rule.price)
          : list
              .mul(new Prisma.Decimal(100).sub(rule.discountPercent ?? 0))
              .div(100)
              .toDecimalPlaces(2, HALF_UP);
        // Ties go to the more specific rule (customer over type, product over category).
        const score =
          (rule.customerId ? 8 : rule.customerType ? 4 : 0) + (rule.productId ? 2 : rule.categoryId ? 1 : 0);
        if (!best || price.lt(best.price) || (price.eq(best.price) && score > best.score)) {
          best = { rule, price, score };
        }
      }
      const useRule = best && best.price.lt(list) ? best : null;
      const unitPrice = useRule ? useRule.price : list;
      const discountPercent = list.isZero()
        ? new Prisma.Decimal(0)
        : list.sub(unitPrice).mul(100).div(list).toDecimalPlaces(2, HALF_UP);
      return {
        productId: product.id,
        listPrice: list.toFixed(2),
        unitPrice: unitPrice.toFixed(2),
        discountPercent: discountPercent.toFixed(2),
        rule: useRule
          ? { id: useRule.rule.id, name: useRule.rule.name, isPromotion: useRule.rule.isPromotion }
          : null,
        reason: useRule
          ? `${useRule.rule.isPromotion ? 'Promotion' : 'Price rule'}: ${useRule.rule.name}`
          : 'List price',
        minSellingPrice: product.minSellingPrice?.toFixed(2) ?? null,
        maxSellingPrice: product.maxSellingPrice?.toFixed(2) ?? null,
        gstRate: new Prisma.Decimal(product.gstRate).toFixed(2),
      };
    });
  }

  /** Price changes of products and rules, newest first, from the audit log (nothing is lost on delete). */
  history(ctx: AuthContext, query: z.infer<typeof historyQuery>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const fields = [
        'sellingPrice',
        'purchasePrice',
        'minSellingPrice',
        'maxSellingPrice',
        'gstRate',
      ] as const;
      const showCost = ctx.permissions.has('product.cost.read');
      const where: Prisma.AuditLogWhereInput = {
        organizationId: ctx.organizationId,
        OR: [
          {
            entityType: 'product',
            action: { in: ['product.created', 'product.updated'] },
            ...(query.productId ? { entityId: query.productId } : {}),
          },
          {
            entityType: 'price_rule',
            ...(query.productId
              ? {
                  OR: [
                    { after: { path: ['productId'], equals: query.productId } },
                    { before: { path: ['productId'], equals: query.productId } },
                  ],
                }
              : {}),
          },
        ],
      };
      const rows = await tx.auditLog.findMany({
        where,
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      const entries = rows
        .map((row) => {
          const before = (row.before ?? {}) as Record<string, unknown>;
          const after = (row.after ?? {}) as Record<string, unknown>;
          if (row.entityType === 'product') {
            const changes = fields
              .filter((field) => showCost || field !== 'purchasePrice')
              .filter(
                (field) =>
                  row.action === 'product.created' ||
                  String(before[field] ?? '') !== String(after[field] ?? ''),
              )
              .filter(
                (field) =>
                  (after[field] !== undefined && after[field] !== null) || before[field] !== undefined,
              )
              .map((field) => ({
                field,
                from: (before[field] as string | null) ?? null,
                to: (after[field] as string | null) ?? null,
              }));
            if (changes.length === 0) return null;
            return {
              id: row.id,
              at: row.createdAt,
              by: row.user,
              action: row.action,
              productId: row.entityId,
              productName: (after.name ?? before.name ?? null) as string | null,
              changes,
              rule: null,
            };
          }
          const rule = (row.action === 'price_rule.deleted' ? before : after) as Record<string, unknown>;
          return {
            id: row.id,
            at: row.createdAt,
            by: row.user,
            action: row.action,
            productId: (rule.productId as string | null) ?? null,
            productName: ((rule.product as { name?: string } | null)?.name ?? null) as string | null,
            changes: [],
            rule: {
              name: rule.name as string,
              price: (rule.price as string | null) ?? null,
              discountPercent: (rule.discountPercent as string | null) ?? null,
            },
          };
        })
        .filter((entry) => entry !== null);
      const page = entries.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
      return toPage(page, entries.length, query);
    });
  }

  private async find(tx: Tx, ctx: AuthContext, id: string) {
    const rule = await tx.productPriceRule.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: ruleInclude,
    });
    if (!rule) throw notFound('Price rule');
    return rule;
  }

  private async check(tx: Tx, ctx: AuthContext, rule: RuleInput) {
    const problems = ruleProblems(rule);
    if (problems.length) {
      throw unprocessable('INVALID_PRICE_RULE', 'The pricing rule is not valid', problems);
    }
    const org = ctx.organizationId;
    if (
      rule.productId &&
      !(await tx.product.findFirst({ where: { id: rule.productId, organizationId: org, deletedAt: null } }))
    ) {
      throw notFound('Product');
    }
    if (
      rule.categoryId &&
      !(await tx.productCategory.findFirst({ where: { id: rule.categoryId, organizationId: org } }))
    ) {
      throw notFound('Category');
    }
    if (
      rule.customerId &&
      !(await tx.customer.findFirst({ where: { id: rule.customerId, organizationId: org, deletedAt: null } }))
    ) {
      throw notFound('Customer');
    }
  }

  private inputOf(rule: ProductPriceRule): RuleInput {
    const text = (value: Prisma.Decimal | null) => (value === null ? null : value.toString());
    const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);
    return {
      productId: rule.productId,
      categoryId: rule.categoryId,
      customerId: rule.customerId,
      customerType: rule.customerType,
      minQuantity: rule.minQuantity.toString(),
      maxQuantity: text(rule.maxQuantity),
      price: text(rule.price),
      discountPercent: text(rule.discountPercent),
      startsOn: day(rule.startsOn),
      endsOn: day(rule.endsOn),
    };
  }

  private columns(body: Partial<z.infer<typeof priceRuleBody>>) {
    const { startsOn, endsOn, ...rest } = body;
    return {
      ...rest,
      ...(startsOn !== undefined ? { startsOn: startsOn ? new Date(startsOn) : null } : {}),
      ...(endsOn !== undefined ? { endsOn: endsOn ? new Date(endsOn) : null } : {}),
    };
  }
}

@ApiTags('Product pricing')
@Controller()
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get('price-rules')
  @RequirePermission('product.read')
  @ApiOperation({ summary: 'Pricing rules (special prices, discounts, quantity bands, promotions)' })
  list(
    @Ctx() ctx: AuthContext,
    @Query({ schema: listPriceRulesQuery }) query: z.infer<typeof listPriceRulesQuery>,
  ) {
    return this.pricing.list(ctx, query);
  }

  @Post('price-rules')
  @RequirePermission('pricing.manage')
  @ApiOperation({ summary: 'Create a pricing rule (audited)' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: priceRuleBody }) body: z.infer<typeof priceRuleBody>) {
    return this.pricing.create(ctx, body);
  }

  @Patch('price-rules/:id')
  @RequirePermission('pricing.manage')
  @ApiOperation({ summary: 'Change a pricing rule (audited; issued documents keep their prices)' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: z.infer<typeof idParam>,
    @Body({ schema: updatePriceRuleBody }) body: z.infer<typeof updatePriceRuleBody>,
  ) {
    return this.pricing.update(ctx, params.id, body);
  }

  @Delete('price-rules/:id')
  @RequirePermission('pricing.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a pricing rule (kept in the pricing history)' })
  async remove(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: z.infer<typeof idParam>,
  ): Promise<void> {
    await this.pricing.remove(ctx, params.id);
  }

  @Get('pricing/resolve')
  @RequirePermission('product.read')
  @ApiOperation({
    summary: 'The price to quote for a product, customer and quantity',
    description:
      'Lowest applicable rule price or the list price, with the reason and the minimum/maximum limits.',
  })
  resolve(
    @Ctx() ctx: AuthContext,
    @Query({ schema: resolvePriceQuery }) query: z.infer<typeof resolvePriceQuery>,
  ) {
    return this.pricing.resolve(ctx, query);
  }

  @Get('pricing/history')
  @RequirePermission('product.read')
  @ApiOperation({ summary: 'Price changes of products and pricing rules (from the audit log)' })
  history(@Ctx() ctx: AuthContext, @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>) {
    return this.pricing.history(ctx, query);
  }
}
