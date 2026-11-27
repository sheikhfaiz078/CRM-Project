import { Module } from '@nestjs/common';
import { CustomersController } from './customers/customers.controller';
import { CustomersService } from './customers/customers.service';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';

/** Customers (contacts, addresses, timeline) and the product catalogue. */
@Module({
  controllers: [CustomersController, ProductsController],
  providers: [CustomersService, ProductsService],
  exports: [CustomersService, ProductsService],
})
export class CatalogModule {}
