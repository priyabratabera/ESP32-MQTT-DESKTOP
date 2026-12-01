import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [AlertsModule, TelemetryModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
