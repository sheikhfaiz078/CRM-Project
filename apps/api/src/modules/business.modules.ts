import { AuthModule } from './auth/auth.module';
import { CoreModule } from './core/core.module';

/** Every business module, in the order they appear in the API documentation. */
export const BusinessModules = [CoreModule, AuthModule];
