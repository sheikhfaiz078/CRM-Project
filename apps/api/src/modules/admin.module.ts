import { Module } from '@nestjs/common';
import { RolesController, RolesService } from './access/roles.controller';
import { AuditLogsController } from './audit/audit-logs.controller';
import { NotificationsController } from './notifications/notifications.controller';
import { SettingsController, SettingsService } from './settings/settings.controller';
import { ExecutivesController, ExecutivesService } from './users/executives';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

/** Users, sales executives, roles, company settings, audit log and notifications. */
@Module({
  controllers: [
    UsersController,
    ExecutivesController,
    RolesController,
    SettingsController,
    AuditLogsController,
    NotificationsController,
  ],
  providers: [UsersService, ExecutivesService, RolesService, SettingsService],
  exports: [SettingsService],
})
export class AdminModule {}
