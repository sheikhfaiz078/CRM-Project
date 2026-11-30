import { Module } from '@nestjs/common';
import { CustomersController } from './customers/customers.controller';
import { CustomersService } from './customers/customers.service';
import { ProductAttributesService } from './products/product-attributes.service';
import {
  ProductAttributesController,
  ProductFilesController,
  ReferenceController,
} from './products/product-extras.controller';
import { ProductFilesService } from './products/product-files.service';
import { PricingController, PricingService } from './products/pricing';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';

/** Customers (contacts, addresses, timeline) and the product catalogue (attributes, images, documents, pricing). */
@Module({
  controllers: [
    CustomersController,
    ProductsController,
    ProductAttributesController,
    ProductFilesController,
    ReferenceController,
    PricingController,
  ],
  providers: [
    CustomersService,
    ProductsService,
    ProductAttributesService,
    ProductFilesService,
    PricingService,
  ],
  exports: [CustomersService, ProductsService, ProductFilesService, PricingService],
})
export class CatalogModule {}
