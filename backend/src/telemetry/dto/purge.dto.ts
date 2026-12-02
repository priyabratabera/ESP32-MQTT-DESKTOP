import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export const PURGE_MAX = 10_000_000;

/** Delete the `count` oldest sensor readings, optionally limited to one device. */
export class PurgeReadingsDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PURGE_MAX)
  count!: number;

  @IsOptional()
  @IsUUID()
  deviceId?: string;
}
