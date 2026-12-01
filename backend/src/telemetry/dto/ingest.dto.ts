import { IsISO8601, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Payload posted by ESP32 firmware. All sensor fields are optional so different boards can share the endpoint. */
export class IngestDto {
  @IsString()
  @MaxLength(32)
  hardwareId!: string;

  @IsOptional() @IsNumber() @Min(-55) @Max(125) temperature?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) humidity?: number;
  @IsOptional() @IsNumber() @Min(300) @Max(1100) pressure?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10000) co2?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100000) powerW?: number;
  @IsOptional() @IsNumber() @Min(-120) @Max(0) rssi?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) batteryLevel?: number;
  @IsOptional() @IsString() @MaxLength(20) firmwareVersion?: string;
  @IsOptional() @IsString() @MaxLength(45) ipAddress?: string;
  @IsOptional() @IsISO8601() recordedAt?: string;
}
