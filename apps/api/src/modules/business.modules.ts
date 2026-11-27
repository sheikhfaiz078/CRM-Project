import { AdminModule } from './admin.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing.module';
import { CatalogModule } from './catalog.module';
import { CoreModule } from './core/core.module';
import { SalesModule } from './sales.module';

/** Every business module of the API. */
export const BusinessModules = [CoreModule, AuthModule, AdminModule, CatalogModule, SalesModule, BillingModule];
