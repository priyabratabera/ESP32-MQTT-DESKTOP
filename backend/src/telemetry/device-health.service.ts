import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Not, Repository } from 'typeorm';
import { Device, DeviceStatus } from '../devices/device.entity';

/** Minutes without a reading after which a device is considered offline. */
const OFFLINE_AFTER_MS = 2 * 60_000;

@Injectable()
export class DeviceHealthService {
  constructor(@InjectRepository(Device) private readonly devices: Repository<Device>) {}

  /** Marks devices that stopped reporting as offline. */
  @Cron(CronExpression.EVERY_30_SECONDS)
  async markStale() {
    await this.devices.update(
      { lastSeenAt: LessThan(new Date(Date.now() - OFFLINE_AFTER_MS)), status: Not(DeviceStatus.OFFLINE) },
      { status: DeviceStatus.OFFLINE },
    );
  }
}
