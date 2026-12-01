import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { DevicesService } from './devices.service';

@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  list() {
    return this.devices.findAllWithLatest();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.devices.findOne(id);
  }
}
