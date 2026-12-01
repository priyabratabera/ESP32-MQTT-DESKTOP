import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AlertsService } from '../alerts/alerts.service';
import { TelemetryService } from '../telemetry/telemetry.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly ds: DataSource,
    private readonly alerts: AlertsService,
    private readonly telemetry: TelemetryService,
  ) {}

  async summary() {
    const [fleet] = await this.ds.query(`
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE status = 'online')::int  AS online,
             COUNT(*) FILTER (WHERE status = 'warning')::int AS warning,
             COUNT(*) FILTER (WHERE status = 'offline')::int AS offline,
             ROUND(AVG(battery_level)::numeric, 1)::float AS "avgBattery",
             ROUND(AVG(rssi)::numeric, 0)::float AS "avgRssi"
      FROM devices`);

    const [env] = await this.ds.query(`
      WITH cur AS (
        SELECT AVG(temperature) t, AVG(humidity) h, AVG(co2) c
        FROM sensor_readings WHERE recorded_at > now() - interval '5 minutes'),
      prev AS (
        SELECT AVG(temperature) t, AVG(humidity) h, AVG(co2) c
        FROM sensor_readings WHERE recorded_at BETWEEN now() - interval '65 minutes' AND now() - interval '60 minutes')
      SELECT ROUND(cur.t::numeric,1)::float AS temperature, ROUND(prev.t::numeric,1)::float AS "temperaturePrev",
             ROUND(cur.h::numeric,1)::float AS humidity,    ROUND(prev.h::numeric,1)::float AS "humidityPrev",
             ROUND(cur.c::numeric,0)::float AS co2,         ROUND(prev.c::numeric,0)::float AS "co2Prev"
      FROM cur, prev`);

    const [power] = await this.ds.query(`
      SELECT ROUND(SUM(p)::numeric / 1000, 2)::float AS "totalKw" FROM (
        SELECT DISTINCT ON (device_id) power_w p FROM sensor_readings
        WHERE power_w IS NOT NULL AND recorded_at > now() - interval '5 minutes'
        ORDER BY device_id, recorded_at DESC) x`);

    const byZone = await this.ds.query(`
      SELECT zone, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status <> 'offline')::int AS active
      FROM devices GROUP BY zone ORDER BY zone`);

    const byType = await this.ds.query(`SELECT type, COUNT(*)::int AS count FROM devices GROUP BY type ORDER BY type`);

    const [uptime] = await this.ds.query(`
      SELECT ROUND(LEAST(100, 100.0 * COUNT(DISTINCT (device_id, floor(extract(epoch FROM now() - recorded_at) / 3600)))
             / NULLIF((SELECT COUNT(*) FROM devices) * 24, 0))::numeric, 2)::float AS pct
      FROM sensor_readings WHERE recorded_at > now() - interval '24 hours'`);

    return {
      fleet,
      environment: env,
      power: { totalKw: power?.totalKw ?? 0 },
      alerts: await this.alerts.counts(),
      throughput: await this.telemetry.throughput(),
      uptime24h: uptime?.pct ?? 0,
      byZone,
      byType,
      generatedAt: new Date().toISOString(),
    };
  }
}
