import { Controller, ForbiddenException, Get } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { SerialConsoleService } from './serial-console.service';

@Controller('serial')
export class SerialConsoleController {
  constructor(private readonly consoleSvc: SerialConsoleService) {}

  /** USB serial ports on the API host (where the ESP32 is plugged in). */
  @Get('ports')
  ports(@CurrentUser() user: AuthUser) {
    if (user.role !== 'admin') throw new ForbiddenException('Only administrators can use the device console');
    return this.consoleSvc.listPorts();
  }
}
