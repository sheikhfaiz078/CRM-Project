import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, RequirePermission } from '../access/access.decorators';
import {
  categoryBody,
  listProductsQuery,
  productBody,
  ProductsService,
  specificationBody,
  updateProductBody,
} from './products.service';

const specParams = z.object({ id: z.uuid(), specId: z.uuid() });
type IdParam = z.infer<typeof idParam>;

@ApiTags('Products')
@Controller()
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get('product-categories')
  @RequirePermission('product.read')
  @ApiOperation({ summary: 'All categories (flat list with parentId; build the tree on the client)' })
  categories(@Ctx() ctx: AuthContext) {
    return this.products.listCategories(ctx);
  }

  @Post('product-categories')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Create a category or subcategory' })
  createCategory(
    @Ctx() ctx: AuthContext,
    @Body({ schema: categoryBody }) body: z.infer<typeof categoryBody>,
  ) {
    return this.products.createCategory(ctx, body);
  }

  @Patch('product-categories/:id')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Rename or move a category' })
  updateCategory(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: categoryBody.partial() }) body: Partial<z.infer<typeof categoryBody>>,
  ) {
    return this.products.updateCategory(ctx, params.id, body);
  }

  @Delete('product-categories/:id')
  @RequirePermission('product.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an empty category' })
  async removeCategory(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.products.removeCategory(ctx, params.id);
  }

  @Get('products')
  @RequirePermission('product.read')
  @ApiOperation({
    summary: 'Search products',
    description: 'purchasePrice is only included with product.cost.read.',
  })
  list(
    @Ctx() ctx: AuthContext,
    @Query({ schema: listProductsQuery }) query: z.infer<typeof listProductsQuery>,
  ) {
    return this.products.list(ctx, query);
  }

  @Post('products')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Create a product (optionally with specifications)' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: productBody }) body: z.infer<typeof productBody>) {
    return this.products.create(ctx, body);
  }

  @Get('products/:id')
  @RequirePermission('product.read')
  @ApiOperation({ summary: 'Get a product with its category and specifications' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.products.get(ctx, params.id);
  }

  @Patch('products/:id')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Update a product' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateProductBody }) body: z.infer<typeof updateProductBody>,
  ) {
    return this.products.update(ctx, params.id, body);
  }

  @Delete('products/:id')
  @RequirePermission('product.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a product (existing quotations and invoices keep their copy)' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.products.remove(ctx, params.id);
  }

  @Get('products/:id/specifications')
  @RequirePermission('product.read')
  @ApiOperation({ summary: 'Technical specifications of a product' })
  specifications(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.products.listSpecifications(ctx, params.id);
  }

  @Put('products/:id/specifications')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Replace all specifications of a product' })
  replaceSpecifications(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: z.array(specificationBody).max(100) }) body: z.infer<typeof specificationBody>[],
  ) {
    return this.products.replaceSpecifications(ctx, params.id, body);
  }

  @Post('products/:id/specifications')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Add one specification' })
  addSpecification(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: specificationBody }) body: z.infer<typeof specificationBody>,
  ) {
    return this.products.addSpecification(ctx, params.id, body);
  }

  @Patch('products/:id/specifications/:specId')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Update one specification' })
  updateSpecification(
    @Ctx() ctx: AuthContext,
    @Param({ schema: specParams }) params: z.infer<typeof specParams>,
    @Body({ schema: specificationBody.partial() }) body: Partial<z.infer<typeof specificationBody>>,
  ) {
    return this.products.updateSpecification(ctx, params.id, params.specId, body);
  }

  @Delete('products/:id/specifications/:specId')
  @RequirePermission('product.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove one specification' })
  async removeSpecification(
    @Ctx() ctx: AuthContext,
    @Param({ schema: specParams }) params: z.infer<typeof specParams>,
  ): Promise<void> {
    await this.products.removeSpecification(ctx, params.id, params.specId);
  }
}
