import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, RequirePermission } from '../access/access.decorators';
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
