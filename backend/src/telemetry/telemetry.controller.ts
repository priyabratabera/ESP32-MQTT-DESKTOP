import { Body, Controller, DefaultValuePipe, ForbiddenException, Get, Headers, HttpCode, Logger, ParseIntPipe, ParseUUIDPipe, Post, Query, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { Public } from '../common/public.decorator';
import { PurgeReadingsDto, PURGE_MAX } from './dto/purge.dto';
import { IngestDto } from './dto/ingest.dto';
import { SeriesQueryDto } from './dto/series-query.dto';
import { TelemetryService } from './telemetry.service';

@Controller('telemetry')
export class TelemetryController {
  private readonly log = new Logger('TelemetryPurge');
  constructor(private readonly telemetry: TelemetryService, private readonly cfg: ConfigService) {}

  /** Endpoint for ESP32 firmware. Authenticated with the shared X-Device-Key header instead of a user JWT. */
  @Public()
  @Post('ingest')
  @HttpCode(202)
  ingest(@Headers('x-device-key') key: string | undefined, @Body() dto: IngestDto) {
    const expected = Buffer.from(this.cfg.get<string>('INGEST_API_KEY') ?? '');
    const given = Buffer.from(key ?? '');
    if (!expected.length || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException('Invalid device key');
    }
    return this.telemetry.ingest(dto);
  }

  @Get('series')
  series(@Query() q: SeriesQueryDto) {
    return this.telemetry.series(q.range, q.deviceId);
  }

  @Get('latest')
  latest(
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
    @Query('deviceId', new ParseUUIDPipe({ optional: true })) deviceId?: string,
  ) {
    return this.telemetry.latest(Math.min(Math.max(limit, 1), 500), deviceId);
  }

  @Get('storage')
  storage(@Query('deviceId', new ParseUUIDPipe({ optional: true })) deviceId?: string) {
    return this.telemetry.storageStats(deviceId);
  }

  @Get('purge-preview')
  purgePreview(
    @Query('count', ParseIntPipe) count: number,
    @Query('deviceId', new ParseUUIDPipe({ optional: true })) deviceId?: string,
  ) {
    return this.telemetry.purgePreview(Math.min(Math.max(count, 1), PURGE_MAX), deviceId);
  }

  /** Admin only: permanently delete the N oldest sensor readings. */
  @Post('purge-oldest')
  @HttpCode(200)
  async purgeOldest(@CurrentUser() user: AuthUser, @Body() dto: PurgeReadingsDto) {
    if (user.role !== 'admin') throw new ForbiddenException('Only administrators can delete readings');
    const result = await this.telemetry.purgeOldest(dto.count, dto.deviceId);
    this.log.warn(`${user.username} deleted ${result.deleted} oldest readings${dto.deviceId ? ` for device ${dto.deviceId}` : ''} (${result.from ?? '-'} → ${result.to ?? '-'})`);
    return result;
  }
}
