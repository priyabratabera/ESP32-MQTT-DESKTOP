import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Device } from '../devices/device.entity';

export enum AlertSeverity {
  CRITICAL = 'critical',
  WARNING = 'warning',
  INFO = 'info',
}

@Entity({ name: 'alerts' })
@Index('idx_alerts_device_metric', ['deviceId', 'metric', 'acknowledged'])
export class Alert {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'device_id', type: 'uuid' })
  deviceId!: string;

  @ManyToOne(() => Device, { onDelete: 'CASCADE', eager: false })
  @JoinColumn({ name: 'device_id' })
  device?: Device;

  @Column({ type: 'enum', enum: AlertSeverity })
  severity!: AlertSeverity;

  @Column({ length: 32 })
  metric!: string;

  @Column({ length: 255 })
  message!: string;

  @Column({ type: 'real', nullable: true })
  value?: number | null;

  @Column({ type: 'real', nullable: true })
  threshold?: number | null;

  @Column({ default: false })
  acknowledged!: boolean;

  @Column({ name: 'acknowledged_by', type: 'varchar', length: 64, nullable: true })
  acknowledgedBy?: string | null;

  @Column({ name: 'acknowledged_at', type: 'timestamptz', nullable: true })
  acknowledgedAt?: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
