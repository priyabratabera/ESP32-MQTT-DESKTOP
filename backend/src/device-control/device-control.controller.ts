import { Body, Controller, ForbiddenException, HttpCode, Param, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { DeviceControlService } from './device-control.service';
import { ExecDto } from './dto/exec.dto';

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

  /** Remote REPL over MQTT (admin only): runs MicroPython code on the device and returns its output. */
  @Post(':id/exec')
  @HttpCode(200)
  exec(@Param('id') id: string, @Body() dto: ExecDto, @CurrentUser() user: AuthUser) {
    if (user?.role !== 'admin') throw new ForbiddenException('Only administrators can run code on devices');
    return this.deviceService.exec(id, dto.code, dto.timeoutMs, user.username);
  }
}
