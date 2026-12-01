import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AlertsService } from '../alerts/alerts.service';
import { Device, DeviceStatus } from '../devices/device.entity';
import { IngestDto } from './dto/ingest.dto';
import { Range } from './dto/series-query.dto';
import { SensorReading } from './sensor-reading.entity';

const RANGE_CFG: Record<Range, { interval: string; bucket: string }> = {
  '1h': { interval: '1 hour', bucket: '2 minutes' },
  '6h': { interval: '6 hours', bucket: '10 minutes' },
  '24h': { interval: '24 hours', bucket: '30 minutes' },
  '7d': { interval: '7 days', bucket: '4 hours' },
};

@Injectable()
export class TelemetryService {
  constructor(
    @InjectRepository(SensorReading) private readonly readings: Repository<SensorReading>,
    @InjectRepository(Device) private readonly devices: Repository<Device>,
    private readonly alerts: AlertsService,
    private readonly ds: DataSource,
  ) {}

  async ingest(dto: IngestDto) {
    const device = await this.devices.findOne({ where: { hardwareId: dto.hardwareId } });
    if (!device) throw new NotFoundException(`Unknown device ${dto.hardwareId}`);
    return this.record(device, dto);
  }

  /** Persists a reading, refreshes device health and evaluates alert thresholds. */
  async record(device: Device, data: Omit<IngestDto, 'hardwareId'>) {
    const reading = await this.readings.save(
      this.readings.create({
        deviceId: device.id,
        temperature: data.temperature ?? null,
        humidity: data.humidity ?? null,
        pressure: data.pressure ?? null,
        co2: data.co2 ?? null,
        powerW: data.powerW ?? null,
        rssi: data.rssi ?? null,
        batteryLevel: data.batteryLevel ?? null,
        recordedAt: data.recordedAt ? new Date(data.recordedAt) : new Date(),
      }),
    );

    const raised = await this.alerts.evaluate(device, reading);
    const hasActive = raised || (await this.alerts.hasActive(device.id));

    await this.devices.update(
      { id: device.id },
      {
        lastSeenAt: reading.recordedAt,
        status: hasActive ? DeviceStatus.WARNING : DeviceStatus.ONLINE,
        ...(data.rssi !== undefined && { rssi: data.rssi }),
        ...(data.batteryLevel !== undefined && { batteryLevel: data.batteryLevel }),
        ...(data.firmwareVersion && { firmwareVersion: data.firmwareVersion }),
        ...(data.ipAddress && { ipAddress: data.ipAddress }),
      },
    );
    return { id: reading.id, recordedAt: reading.recordedAt };
  }

  /** Time-bucketed averages for charting. */
  async series(range: Range, deviceId?: string) {
    const cfg = RANGE_CFG[range];
    const params: unknown[] = [cfg.bucket, cfg.interval];
    let filter = '';
    if (deviceId) {
      params.push(deviceId);
      filter = 'AND device_id = $3';
    }
    const rows: Array<Record<string, any>> = await this.ds.query(
      `SELECT date_bin($1::interval, recorded_at, TIMESTAMPTZ '2000-01-01') AS bucket,
              ROUND(AVG(temperature)::numeric, 2)::float AS temperature,
              ROUND(AVG(humidity)::numeric, 2)::float    AS humidity,
              ROUND(AVG(pressure)::numeric, 1)::float    AS pressure,
              ROUND(AVG(co2)::numeric, 0)::float         AS co2,
              ROUND((AVG(power_w) * COUNT(DISTINCT device_id) FILTER (WHERE power_w IS NOT NULL))::numeric / 1000, 2)::float AS power,
              COUNT(*)::int AS samples
       FROM sensor_readings
       WHERE recorded_at > now() - $2::interval ${filter}
       GROUP BY bucket
       ORDER BY bucket`,
      params,
    );
    return rows.map((r) => ({ ...r, bucket: new Date(r.bucket).toISOString() }));
  }

  async latest(limit: number, deviceId?: string) {
    const rows: Array<Record<string, any>> = await this.ds.query(
      `SELECT r.id, r.temperature, r.humidity, r.pressure, r.co2, r.power_w AS "powerW", r.rssi,
              r.battery_level AS "batteryLevel", r.recorded_at AS "recordedAt",
              d.id AS "deviceId", d.name AS "deviceName", d.hardware_id AS "hardwareId", d.zone
       FROM sensor_readings r JOIN devices d ON d.id = r.device_id
       ${deviceId ? 'WHERE r.device_id = $2' : ''}
       ORDER BY r.recorded_at DESC
       LIMIT $1`,
      deviceId ? [limit, deviceId] : [limit],
    );
    return rows;
  }

  async throughput() {
    const [row] = await this.ds.query(`
      SELECT COUNT(*) FILTER (WHERE recorded_at > now() - interval '24 hours')::int AS last24h,
             COUNT(*) FILTER (WHERE recorded_at > now() - interval '1 minute')::int AS last1m,
             COUNT(*)::int AS total
      FROM sensor_readings`);
    return row as { last24h: number; last1m: number; total: number };
  }
}
