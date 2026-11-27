import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { CognitoIdentityAdmin, CognitoOAuthService, IdentityAdmin } from './cognito.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [CognitoOAuthService, { provide: IdentityAdmin, useClass: CognitoIdentityAdmin }],
  exports: [IdentityAdmin],
})
export class AuthModule {}
