import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertsModule } from '../alerts/alerts.module';
import { DevicesModule } from '../devices/devices.module';
import { DeviceHealthService } from './device-health.service';
import { SensorReading } from './sensor-reading.entity';
import { TelemetryController } from './telemetry.controller';
import { TelemetryService } from './telemetry.service';

@Module({
  imports: [TypeOrmModule.forFeature([SensorReading]), DevicesModule, AlertsModule],
  controllers: [TelemetryController],
  providers: [TelemetryService, DeviceHealthService],
  exports: [TelemetryService],
})
export class TelemetryModule {}
