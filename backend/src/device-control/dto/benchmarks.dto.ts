import { IsNumber, IsOptional, Max, Min } from 'class-validator';

/**
 * Benchmarks for the SENSOR LED mode. A number sets it, null clears it, a missing key keeps it.
 * Above the temperature benchmark the red LED blinks, below it green; above the humidity benchmark
 * blue, below it white.
 */
export class BenchmarksDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(-40)
  @Max(80)
  temperature?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  @Max(100)
  humidity?: number | null;
}
