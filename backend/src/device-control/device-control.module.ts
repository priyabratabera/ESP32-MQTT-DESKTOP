import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Device } from '../devices/device.entity';
import { MqttModule } from '../mqtt/mqtt.module';
import { DeviceControlController } from './device-control.controller';
import { DeviceControlService } from './device-control.service';

@Module({
  imports: [TypeOrmModule.forFeature([Device]), MqttModule],
  controllers: [DeviceControlController],
  providers: [DeviceControlService],
})
export class DeviceControlModule {}
