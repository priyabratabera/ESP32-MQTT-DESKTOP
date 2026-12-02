import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/** MicroPython source to run on the device (remote REPL over MQTT). */
export class ExecDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000) // fits comfortably in a default umqtt / broker packet
  code!: string;

  /** How long to wait for the device's reply. */
  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60000)
  timeoutMs?: number;
}
