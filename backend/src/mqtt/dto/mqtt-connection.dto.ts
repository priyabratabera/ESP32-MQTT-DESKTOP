import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength,
  ValidateIf,
} from 'class-validator';
import { DeviceType } from '../../devices/device.entity';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

/** Broker settings shared by "test connection" and "save". */
export class BrokerSettingsDto {
  @IsIn(['mqtt', 'mqtts', 'ws', 'wss'])
  protocol!: 'mqtt' | 'mqtts' | 'ws' | 'wss';

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(253)
  @Matches(/^[A-Za-z0-9.-]+$|^\[[0-9a-fA-F:]+\]$/, { message: 'host must be a hostname or IP address without protocol or port' })
  host!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  port!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^\/[\w\-./]*$/, { message: 'path must start with /' })
  @MaxLength(120)
  path?: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  clientId!: string;

  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(128)
  username?: string | null;

  /** Omit (or send undefined) on update to keep the stored password; send "" to clear it. */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  password?: string;

  @IsBoolean()
  rejectUnauthorized!: boolean;

  @IsIn(['ca_signed', 'self_signed'])
  certificateMode!: 'ca_signed' | 'self_signed';

  @ValidateIf((o) => o.caCert !== null && o.caCert !== undefined && o.caCert !== '')
  @IsString()
  @Matches(/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/, { message: 'caCert must be a PEM certificate' })
  @MaxLength(20000)
  caCert?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(120)
  alpn?: string | null;

  @IsIn(['3.1', '3.1.1', '5.0'])
  mqttVersion!: '3.1' | '3.1.1' | '5.0';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  connectTimeoutSec!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3600)
  keepAliveSec!: number;

  @IsBoolean()
  autoReconnect!: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(500)
  @Max(600000)
  reconnectPeriodMs!: number;
}

export class SaveDeviceConnectionDto extends BrokerSettingsDto {
  // ---- device ----
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  @Matches(/^[\w.:-]+$/, { message: 'deviceId may contain letters, digits, _ . : -' })
  deviceId!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  deviceName!: string;

  @IsIn(Object.values(DeviceType))
  deviceType!: DeviceType;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  zone?: string;

  // ---- connection ----
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(/^(?!.*#.)(?!\s*$)[^\s]+$/, { each: true, message: 'each topic must be non-empty, without spaces, and # only at the end' })
  topics!: string[];

  @Type(() => Number)
  @IsIn([0, 1, 2])
  qos!: 0 | 1 | 2;

  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(255)
  @Matches(/^[^#+\s]+$/, { message: 'command topic cannot contain wildcards or spaces' })
  commandTopic?: string | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateDeviceConnectionDto extends PartialType(SaveDeviceConnectionDto) {}

export class TestConnectionDto extends BrokerSettingsDto {
  /** When testing an existing connection with the password field left blank, use the stored password. */
  @IsOptional()
  @IsString()
  connectionId?: string;
}

export class CommandDto {
  @IsString()
  @MaxLength(32)
  deviceId!: string;

  /** Command body published as JSON. */
  @IsObject()
  command!: Record<string, unknown>;
}
