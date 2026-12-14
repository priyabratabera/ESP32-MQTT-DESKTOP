import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum DeviceType {
  ENVIRONMENTAL = 'environmental',
  AIR_QUALITY = 'air_quality',
  POWER = 'power',
  GATEWAY = 'gateway',
}

export enum DeviceStatus {
  ONLINE = 'online',
  WARNING = 'warning',
  OFFLINE = 'offline',
}

@Entity({ name: 'devices' })
export class Device {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Hardware identifier flashed into the ESP32 firmware, e.g. ESP32-0001 */
  @Index({ unique: true })
  @Column({ name: 'hardware_id', length: 32 })
  hardwareId!: string;

  @Column({ length: 120 })
  name!: string;

  @Column({ type: 'enum', enum: DeviceType, default: DeviceType.ENVIRONMENTAL })
  type!: DeviceType;

  @Column({ length: 120 })
  location!: string;

  @Column({ length: 60 })
  zone!: string;

  @Column({ type: 'double precision', nullable: true })
  latitude?: number;

  @Column({ type: 'double precision', nullable: true })
  longitude?: number;

  @Column({ name: 'firmware_version', length: 20, default: '1.0.0' })
  firmwareVersion!: string;

  @Column({ name: 'ip_address', length: 45, nullable: true })
  ipAddress?: string;

  @Column({ name: 'mac_address', length: 17, nullable: true })
  macAddress?: string;

  @Column({ type: 'enum', enum: DeviceStatus, default: DeviceStatus.OFFLINE })
  status!: DeviceStatus;

  @Column({ name: 'battery_level', type: 'real', nullable: true })
  batteryLevel?: number | null;

  @Column({ type: 'integer', nullable: true })
  rssi?: number | null;

  /** SENSOR LED mode benchmarks (null = not set). Also saved on the device (NVS) and re-sent if it differs. */
  @Column({ name: 'benchmark_temperature', type: 'double precision', nullable: true })
  benchmarkTemperature?: number | null;

  @Column({ name: 'benchmark_humidity', type: 'double precision', nullable: true })
  benchmarkHumidity?: number | null;

  @Column({ name: 'last_seen_at', type: 'timestamptz', nullable: true })
  lastSeenAt?: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
