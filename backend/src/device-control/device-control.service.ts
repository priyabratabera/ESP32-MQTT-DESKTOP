import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Device } from '../devices/device.entity';
import { MqttManagerService } from '../mqtt/mqtt-manager.service';

export type PowerCommand = 'TURN_ON' | 'TURN_OFF';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class DeviceControlService {
  private readonly log = new Logger('DeviceControl');
  private seq = Date.now() % 1_000_000;

  constructor(
    @InjectRepository(Device) private readonly devices: Repository<Device>,
    private readonly mqtt: MqttManagerService,
  ) {}

  /**
   * Publish a command to the device's MQTT command topic. `id` is the device UUID or its hardware
   * id (e.g. ESP32-001). Resolves once the broker has accepted the publish (QoS ≥ 1: PUBACK) —
   * the device confirms execution separately on its ack / status topic.
   */
  async sendCommand(id: string, command: PowerCommand, requestedBy?: string) {
    const device = await this.devices.findOne({ where: UUID.test(id) ? [{ id }, { hardwareId: id }] : { hardwareId: id } });
    if (!device) throw new NotFoundException(`Device ${id} not found`);

    const messageId = ++this.seq;
    const sentAt = new Date();
    let topic: string;
    try {
      ({ topic } = await this.mqtt.publish(device.hardwareId, {
        command,
        message_id: messageId,
        timestamp: Math.floor(sentAt.getTime() / 1000),
        source: 'dashboard',
      }));
    } catch (e) {
      const msg = (e as Error).message;
      // configuration problems are the caller's to fix; a down broker is temporary
      if (/not connected/i.test(msg)) throw new ServiceUnavailableException(msg);
      throw new BadRequestException(msg);
    }
    this.log.log(`${requestedBy ?? 'unknown'} → ${device.hardwareId}: ${command} (message ${messageId}) on ${topic}`);
    return { accepted: true, deviceId: device.id, hardwareId: device.hardwareId, command, messageId, topic, sentAt: sentAt.toISOString() };
  }
}
