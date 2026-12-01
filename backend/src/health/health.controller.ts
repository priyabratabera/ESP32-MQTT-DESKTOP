import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { Public } from '../common/public.decorator';

@Controller('health')
export class HealthController {
  constructor(private readonly ds: DataSource) {}

  @Public()
  @SkipThrottle()
  @Get()
  async check() {
    const started = Date.now();
    try {
      await this.ds.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }
    return { status: 'ok', database: 'up', dbLatencyMs: Date.now() - started, uptimeSec: Math.round(process.uptime()) };
  }
}
