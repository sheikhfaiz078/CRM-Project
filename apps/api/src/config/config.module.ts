import { Global, Module } from '@nestjs/common';
import { ENV, parseEnv } from './env';

/** Validated configuration, injectable anywhere with `@Inject(ENV) env: Env`. */
@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => parseEnv(process.env) }],
  exports: [ENV],
})
export class ConfigModule {}
