import { Global, Injectable, Logger, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { SystemDb } from '../../prisma/tenant-db.service';
import { AccessGuard } from '../access/access.guard';
import { ScopeService } from '../access/scope.service';
import { SessionService } from '../access/session.service';
import { TokenVerifier } from '../auth/token-verifier.service';
import { AuditService } from './audit.service';
import { NumberingService } from './numbering';
import { Notifier } from './notifier.service';
import { syncPermissionCatalog } from './organization-setup';

/** Keeps the `permissions` table in line with the code-defined catalogue. */
@Injectable()
class PermissionCatalogSync implements OnApplicationBootstrap {
  constructor(private readonly system: SystemDb) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await syncPermissionCatalog(this.system.client);
    } catch (error) {
      // Start anyway so /health can report the database problem; permissions sync on next start.
      new Logger(PermissionCatalogSync.name).warn(
        `Permission catalogue not synchronised: ${(error as Error).message.split('\n')[0]}`,
      );
    }
  }
}

/** Cross-cutting services used by every business module. */
@Global()
@Module({
  providers: [
    AuditService,
    Notifier,
    NumberingService,
    ScopeService,
    SessionService,
    TokenVerifier,
    AccessGuard,
    PermissionCatalogSync,
  ],
  exports: [
    AuditService,
    Notifier,
    NumberingService,
    ScopeService,
    SessionService,
    TokenVerifier,
    AccessGuard,
  ],
})
export class CoreModule {}
