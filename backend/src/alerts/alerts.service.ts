import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { Device } from '../devices/device.entity';
import { SensorReading } from '../telemetry/sensor-reading.entity';
import { Alert, AlertSeverity } from './alert.entity';

interface Rule {
  metric: keyof SensorReading;
  label: string;
  unit: string;
  warn: number;
  crit: number;
  direction: 'above' | 'below';
}

export const ALERT_RULES: Rule[] = [
  { metric: 'temperature', label: 'Temperature', unit: '°C', warn: 35, crit: 40, direction: 'above' },
  { metric: 'humidity', label: 'Humidity', unit: '%', warn: 75, crit: 85, direction: 'above' },
  { metric: 'co2', label: 'CO₂', unit: 'ppm', warn: 1200, crit: 2000, direction: 'above' },
  { metric: 'batteryLevel', label: 'Battery', unit: '%', warn: 20, crit: 10, direction: 'below' },
  { metric: 'rssi', label: 'Signal strength', unit: 'dBm', warn: -85, crit: -92, direction: 'below' },
];

/** Suppress duplicate alerts for the same device + metric inside this window. */
const DEDUPE_MS = 15 * 60_000;

@Injectable()
export class AlertsService {
  constructor(@InjectRepository(Alert) private readonly repo: Repository<Alert>) {}

  /** Returns true when at least one alert was raised for this reading. */
  async evaluate(device: Device, reading: SensorReading): Promise<boolean> {
    let raised = false;
    for (const rule of ALERT_RULES) {
      const value = reading[rule.metric] as number | null | undefined;
      if (value === null || value === undefined) continue;
      const breach = (t: number) => (rule.direction === 'above' ? value >= t : value <= t);
      const severity = breach(rule.crit) ? AlertSeverity.CRITICAL : breach(rule.warn) ? AlertSeverity.WARNING : null;
      if (!severity) continue;

      // Skip while an alert for this metric is still open, or one was raised (and acknowledged) very recently.
      const recent = await this.repo.exists({
        where: [
          { deviceId: device.id, metric: rule.metric, acknowledged: false },
          { deviceId: device.id, metric: rule.metric, createdAt: MoreThan(new Date(Date.now() - DEDUPE_MS)) },
        ],
      });
      if (recent) continue;

      const threshold = severity === AlertSeverity.CRITICAL ? rule.crit : rule.warn;
      await this.repo.save(
        this.repo.create({
          deviceId: device.id,
          severity,
          metric: rule.metric,
          value: Math.round(value * 10) / 10,
          threshold,
          message: `${rule.label} ${rule.direction === 'above' ? 'above' : 'below'} ${threshold}${rule.unit} on ${device.name}`,
        }),
      );
      raised = true;
    }
    return raised;
  }

  hasActive(deviceId: string) {
    return this.repo.exists({ where: { deviceId, acknowledged: false } });
  }

  list(status: 'active' | 'all', limit: number) {
    return this.repo.find({
      where: status === 'active' ? { acknowledged: false } : {},
      relations: { device: true },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  async acknowledge(id: string, username: string) {
    const alert = await this.repo.findOne({ where: { id } });
    if (!alert) throw new NotFoundException('Alert not found');
    if (!alert.acknowledged) {
      alert.acknowledged = true;
      alert.acknowledgedBy = username;
      alert.acknowledgedAt = new Date();
      await this.repo.save(alert);
    }
    return alert;
  }

  async counts() {
    const rows: Array<{ severity: AlertSeverity; count: number }> = await this.repo
      .createQueryBuilder('a')
      .select('a.severity', 'severity')
      .addSelect('COUNT(*)::int', 'count')
      .where('a.acknowledged = false')
      .groupBy('a.severity')
      .getRawMany();
    const out = { critical: 0, warning: 0, info: 0, total: 0 };
    for (const r of rows) {
      out[r.severity] = r.count;
      out.total += r.count;
    }
    return out;
  }
}
