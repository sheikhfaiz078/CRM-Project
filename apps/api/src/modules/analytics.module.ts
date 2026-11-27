import { Module } from '@nestjs/common';
import { DashboardController, DashboardService } from './reports/dashboard.controller';
import { ReportsController, ReportsService } from './reports/reports.controller';

/** Dashboard figures and reports (live SQL aggregates within the caller's scope). */
@Module({
  controllers: [DashboardController, ReportsController],
  providers: [DashboardService, ReportsService],
})
export class AnalyticsModule {}
