import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertsModule } from '../alerts/alerts.module';
import { AuthModule } from '../auth/auth.module';
import { GeoService } from '../common/geo.service';
import { SecretBoxService } from '../common/secret-box.service';
import { Device } from '../devices/device.entity';
import { LiveGateway } from '../live/live.gateway';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { MqttConnection } from './mqtt-connection.entity';
import { MqttConnectionsService } from './mqtt-connections.service';
import { MqttController } from './mqtt.controller';
import { MqttManagerService } from './mqtt-manager.service';

@Module({
  imports: [TypeOrmModule.forFeature([MqttConnection, Device]), TelemetryModule, AlertsModule, AuthModule],
  controllers: [MqttController],
  providers: [SecretBoxService, GeoService, MqttManagerService, MqttConnectionsService, LiveGateway],
  exports: [MqttManagerService],
})
export class MqttModule {}
