import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { DeviceControlService } from './device-control.service';

/** Power control. `:id` is the device UUID or hardware id (e.g. ESP32-001). */
@Controller('devices')
export class DeviceControlController {
  constructor(private readonly deviceService: DeviceControlService) {}

  @Post(':id/on')
  @HttpCode(202)
  turnOn(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.deviceService.sendCommand(id, 'TURN_ON', user?.username);
  }

  @Post(':id/off')
  @HttpCode(202)
  turnOff(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.deviceService.sendCommand(id, 'TURN_OFF', user?.username);
  }
}
