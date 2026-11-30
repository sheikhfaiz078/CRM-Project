import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { forbidden } from '../../common/errors';
import { Ctx, RequirePermission } from '../access/access.decorators';
import { importCustomersBody } from './customer-import';
import {
  addressBody,
  contactBody,
  createCustomerBody,
  CustomersService,
  listCustomersQuery,
  updateCustomerBody,
} from './customers.service';

const contactParams = z.object({ id: z.uuid(), contactId: z.uuid() });
const addressParams = z.object({ id: z.uuid(), addressId: z.uuid() });
type IdParam = z.infer<typeof idParam>;

@ApiTags('Customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermission('customer.read')
  @ApiOperation({ summary: 'Search customers' })
  list(
    @Ctx() ctx: AuthContext,
    @Query({ schema: listCustomersQuery }) query: z.infer<typeof listCustomersQuery>,
  ) {
    return this.customers.list(ctx, query);
  }

  @Get('export')
  @RequirePermission('customer.export')
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Export customers as CSV',
    description:
      'Same filters as the list (paging ignored); up to 10,000 rows. Needs customer.read too. Audited.',
  })
  async export(
    @Ctx() ctx: AuthContext,
    @Query({ schema: listCustomersQuery }) query: z.infer<typeof listCustomersQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!ctx.permissions.has('customer.read')) {
      throw forbidden('Requires the customer.read permission');
    }
    const csv = await this.customers.export(ctx, query);
    res
      .type('text/csv; charset=utf-8')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.csv"`,
      );
    return csv;
  }

  @Post('import')
  @RequirePermission('customer.create')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Import customers from CSV (preview first)',
    description:
      'mode=preview validates every row and saves nothing; mode=import saves the valid rows in one transaction. ' +
      'Rows that duplicate an existing customer (mobile, e-mail or GSTIN) or another row are never imported.',
  })
  importCsv(
    @Ctx() ctx: AuthContext,
    @Body({ schema: importCustomersBody }) body: z.infer<typeof importCustomersBody>,
  ) {
    return this.customers.importCsv(ctx, body);
  }

  @Post()
  @RequirePermission('customer.create')
  @ApiOperation({
    summary: 'Create a customer',
    description:
      'Phone numbers are normalised to E.164. GSTIN is validated (check digit) and sets the state code and PAN. ' +
      'Returns 409 DUPLICATE_CUSTOMER when the mobile, e-mail or GSTIN already exists, unless allowDuplicate is true.',
  })
  create(
    @Ctx() ctx: AuthContext,
    @Body({ schema: createCustomerBody }) body: z.infer<typeof createCustomerBody>,
  ) {
    return this.customers.create(ctx, body);
  }

  @Get(':id')
  @RequirePermission('customer.read')
  @ApiOperation({ summary: 'Get a customer with contacts and addresses' })
  get(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.customers.get(ctx, params.id);
  }

  @Patch(':id')
  @RequirePermission('customer.update')
  @ApiOperation({ summary: 'Update a customer' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateCustomerBody }) body: z.infer<typeof updateCustomerBody>,
  ) {
    return this.customers.update(ctx, params.id, body);
  }

  @Delete(':id')
  @RequirePermission('customer.delete')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a customer (blocked while invoices are unpaid)' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.customers.remove(ctx, params.id);
  }

  @Post(':id/deactivate')
  @RequirePermission('customer.update')
  @HttpCode(200)
  @ApiOperation({ summary: 'Deactivate a customer: kept on record, no new quotations or invoices' })
  deactivate(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.customers.setActive(ctx, params.id, false);
  }

  @Post(':id/activate')
  @RequirePermission('customer.update')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reactivate a customer' })
  activate(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.customers.setActive(ctx, params.id, true);
  }

  @Get(':id/timeline')
  @RequirePermission('customer.read')
  @ApiOperation({ summary: '360° history: leads, follow-ups, quotations, invoices, payments and e-mails' })
  timeline(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam) {
    return this.customers.timeline(ctx, params.id);
  }

  @Post(':id/contacts')
  @RequirePermission('customer.update')
  @ApiOperation({ summary: 'Add a contact person' })
  addContact(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: contactBody }) body: z.infer<typeof contactBody>,
  ) {
    return this.customers.addContact(ctx, params.id, body);
  }

  @Patch(':id/contacts/:contactId')
  @RequirePermission('customer.update')
  @ApiOperation({ summary: 'Update a contact person' })
  updateContact(
    @Ctx() ctx: AuthContext,
    @Param({ schema: contactParams }) params: z.infer<typeof contactParams>,
    @Body({ schema: contactBody.partial() }) body: Partial<z.infer<typeof contactBody>>,
  ) {
    return this.customers.updateContact(ctx, params.id, params.contactId, body);
  }

  @Delete(':id/contacts/:contactId')
  @RequirePermission('customer.update')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a contact person' })
  async removeContact(
    @Ctx() ctx: AuthContext,
    @Param({ schema: contactParams }) params: z.infer<typeof contactParams>,
  ): Promise<void> {
    await this.customers.removeContact(ctx, params.id, params.contactId);
  }

  @Post(':id/addresses')
  @RequirePermission('customer.update')
  @ApiOperation({ summary: 'Add a billing or shipping address' })
  addAddress(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: addressBody }) body: z.infer<typeof addressBody>,
  ) {
    return this.customers.addAddress(ctx, params.id, body);
  }

  @Patch(':id/addresses/:addressId')
  @RequirePermission('customer.update')
  @ApiOperation({ summary: 'Update an address' })
  updateAddress(
    @Ctx() ctx: AuthContext,
    @Param({ schema: addressParams }) params: z.infer<typeof addressParams>,
    @Body({ schema: addressBody.partial() }) body: Partial<z.infer<typeof addressBody>>,
  ) {
    return this.customers.updateAddress(ctx, params.id, params.addressId, body);
  }

  @Delete(':id/addresses/:addressId')
  @RequirePermission('customer.update')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove an address' })
  async removeAddress(
    @Ctx() ctx: AuthContext,
    @Param({ schema: addressParams }) params: z.infer<typeof addressParams>,
  ): Promise<void> {
    await this.customers.removeAddress(ctx, params.id, params.addressId);
  }
}
