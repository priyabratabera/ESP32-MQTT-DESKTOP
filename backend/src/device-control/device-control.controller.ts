import { BadRequestException, Body, Controller, ForbiddenException, HttpCode, Param, Post, Put } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { DeviceControlService, LED_MODES, LED_NAMES, LedMode, LedName } from './device-control.service';
import { BenchmarksDto } from './dto/benchmarks.dto';
import { ExecDto } from './dto/exec.dto';

/** Power control and restart. `:id` is the device UUID or hardware id (e.g. ESP32-001). */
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

  /**
   * Switch one LED (MANUAL mode only): publishes {"command":"LED","led":"white","state":"ON"}. The firmware
   * acks on <base>/ack with "mode" and "leds"; it rejects the command while AUTO or SENSOR mode is on.
   */
  @Post(':id/leds/:led/:state')
  @HttpCode(202)
  led(@Param('id') id: string, @Param('led') led: string, @Param('state') state: string, @CurrentUser() user: AuthUser) {
    const name = led.toLowerCase() as LedName;
    const s = state.toUpperCase();
    if (!LED_NAMES.includes(name)) throw new BadRequestException(`led must be one of ${LED_NAMES.join(', ')}`);
    if (s !== 'ON' && s !== 'OFF') throw new BadRequestException('state must be on or off');
    return this.deviceService.sendCommand(id, 'LED', user?.username, { led: name, state: s });
  }

  /** LED mode: MANUAL (individual switches, default), AUTO (chase loop) or SENSOR (reserved). All LEDs go off on a change. */
  @Post(':id/led-mode/:mode')
  @HttpCode(202)
  ledMode(@Param('id') id: string, @Param('mode') mode: string, @CurrentUser() user: AuthUser) {
    const m = mode.toUpperCase() as LedMode;
    if (!LED_MODES.includes(m)) throw new BadRequestException(`mode must be one of ${LED_MODES.join(', ')}`);
    return this.deviceService.sendCommand(id, 'SET_MODE', user?.username, { mode: m });
  }

  /**
   * Save the SENSOR LED mode benchmarks ({"temperature": 25.5, "humidity": 60}; null clears, missing keeps)
   * and send them to the device ({"command":"SET_BENCHMARKS",…}). Saved even when the device is offline:
   * it is sent again when its heartbeat reports different values.
   */
  @Put(':id/benchmarks')
  @HttpCode(200)
  benchmarks(@Param('id') id: string, @Body() dto: BenchmarksDto, @CurrentUser() user: AuthUser) {
    return this.deviceService.setBenchmarks(id, dto, user?.username);
  }

  /**
   * Reboot the device (admin only). 202: the broker accepted the command. The C++ firmware confirms on
   * <base>/ack ({"command":"RESTART","status":"SUCCESS","request_id":…}), disconnects (retained OFFLINE),
   * reboots and publishes ONLINE again. It ignores a replayed RESTART with an already-used message_id.
   */
  @Post(':id/restart')
  @HttpCode(202)
  restart(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    if (user?.role !== 'admin') throw new ForbiddenException('Only administrators can restart devices');
    return this.deviceService.sendCommand(id, 'RESTART', user.username);
  }

  /** Remote REPL over MQTT (admin only): runs MicroPython code on the device and returns its output. */
  @Post(':id/exec')
  @HttpCode(200)
  exec(@Param('id') id: string, @Body() dto: ExecDto, @CurrentUser() user: AuthUser) {
    if (user?.role !== 'admin') throw new ForbiddenException('Only administrators can run code on devices');
    return this.deviceService.exec(id, dto.code, dto.timeoutMs, user.username);
  }
}
