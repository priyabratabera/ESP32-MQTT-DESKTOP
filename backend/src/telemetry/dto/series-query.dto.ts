import { IsIn, IsOptional, IsUUID } from 'class-validator';

export const RANGES = ['1h', '6h', '24h', '7d'] as const;
export type Range = (typeof RANGES)[number];

export class SeriesQueryDto {
  @IsOptional()
  @IsIn(RANGES as unknown as string[])
  range: Range = '24h';

  @IsOptional()
  @IsUUID()
  deviceId?: string;
}
