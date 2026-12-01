import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Device } from './device.entity';

@Injectable()
export class DevicesService {
  constructor(
    @InjectRepository(Device) private readonly repo: Repository<Device>,
    private readonly ds: DataSource,
  ) {}

  /** All devices together with their most recent reading. */
  async findAllWithLatest() {
    const devices = await this.repo.find({ order: { zone: 'ASC', name: 'ASC' } });
    const latest: Array<Record<string, any>> = await this.ds.query(`
      SELECT DISTINCT ON (device_id) device_id, temperature, humidity, pressure, co2, power_w, recorded_at
      FROM sensor_readings
      WHERE recorded_at > now() - interval '1 day'
      ORDER BY device_id, recorded_at DESC
    `);
    const byId = new Map(latest.map((r) => [r.device_id, r]));
    return devices.map((d) => {
      const r = byId.get(d.id);
      return {
        ...d,
        latest: r
          ? {
              temperature: r.temperature,
              humidity: r.humidity,
              pressure: r.pressure,
              co2: r.co2,
              powerW: r.power_w,
              recordedAt: r.recorded_at,
            }
          : null,
      };
    });
  }

  async findOne(id: string) {
    const device = await this.repo.findOne({ where: { id } });
    if (!device) throw new NotFoundException('Device not found');
    return device;
  }

  findByHardwareId(hardwareId: string) {
    return this.repo.findOne({ where: { hardwareId } });
  }
}
