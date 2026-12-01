import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Device } from '../devices/device.entity';

@Entity({ name: 'sensor_readings' })
@Index('idx_readings_device_time', ['deviceId', 'recordedAt'])
@Index('idx_readings_time', ['recordedAt'])
export class SensorReading {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'device_id', type: 'uuid' })
  deviceId!: string;

  @ManyToOne(() => Device, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'device_id' })
  device?: Device;

  @Column({ type: 'real', nullable: true })
  temperature?: number | null;

  @Column({ type: 'real', nullable: true })
  humidity?: number | null;

  @Column({ type: 'real', nullable: true })
  pressure?: number | null;

  @Column({ type: 'real', nullable: true })
  co2?: number | null;

  @Column({ name: 'power_w', type: 'real', nullable: true })
  powerW?: number | null;

  @Column({ type: 'integer', nullable: true })
  rssi?: number | null;

  @Column({ name: 'battery_level', type: 'real', nullable: true })
  batteryLevel?: number | null;

  @Column({ name: 'recorded_at', type: 'timestamptz', default: () => 'now()' })
  recordedAt!: Date;
}
