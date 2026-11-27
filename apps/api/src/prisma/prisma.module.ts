import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { SystemDb, TenantDb } from './tenant-db.service';

@Global()
@Module({
  providers: [PrismaService, TenantDb, SystemDb],
  exports: [PrismaService, TenantDb, SystemDb],
})
export class PrismaModule {}
