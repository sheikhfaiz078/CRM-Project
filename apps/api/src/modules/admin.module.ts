import { Module } from '@nestjs/common';
import { RolesController, RolesService } from './access/roles.controller';
import { AuditLogsController } from './audit/audit-logs.controller';
import { NotificationsController } from './notifications/notifications.controller';
import { SettingsController, SettingsService } from './settings/settings.controller';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

/** Users, roles, company settings, audit log and notifications. */
@Module({
  controllers: [
    UsersController,
    RolesController,
    SettingsController,
    AuditLogsController,
    NotificationsController,
  ],
  providers: [UsersService, RolesService, SettingsService],
  exports: [SettingsService],
})
export class AdminModule {}
