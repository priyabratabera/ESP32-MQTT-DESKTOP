import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseBoolPipe, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CommandDto, SaveDeviceConnectionDto, TestConnectionDto, UpdateDeviceConnectionDto } from './dto/mqtt-connection.dto';
import { MqttConnectionsService } from './mqtt-connections.service';
import { MqttManagerService } from './mqtt-manager.service';

@Controller('mqtt')
export class MqttController {
  constructor(private readonly connections: MqttConnectionsService, private readonly manager: MqttManagerService) {}

  @Get('connections')
  list() {
    return this.connections.list();
  }

  @Get('connections/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.connections.get(id);
  }

  @Post('connections')
  create(@Body() dto: SaveDeviceConnectionDto) {
    return this.connections.create(dto);
  }

  @Patch('connections/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDeviceConnectionDto) {
    return this.connections.update(id, dto);
  }

  @Post('connections/:id/enabled/:value')
  @HttpCode(200)
  setEnabled(@Param('id', ParseUUIDPipe) id: string, @Param('value', ParseBoolPipe) value: boolean) {
    return this.connections.setEnabled(id, value);
  }

  @Delete('connections/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.connections.remove(id);
  }

  @Post('test')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  test(@Body() dto: TestConnectionDto) {
    return this.connections.test(dto);
  }

  @Post('commands')
  @HttpCode(202)
  async command(@Body() dto: CommandDto) {
    try {
      return await this.manager.publish(dto.deviceId, dto.command);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
}
