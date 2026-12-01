import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Device } from '../devices/device.entity';

export type MqttProtocol = 'mqtt' | 'mqtts' | 'ws' | 'wss';
export type MqttVersion = '3.1' | '3.1.1' | '5.0';
export type CertificateMode = 'ca_signed' | 'self_signed';

/** Broker connection settings for one device. The backend keeps one live MQTT client per enabled row. */
@Entity({ name: 'mqtt_connections' })
export class MqttConnection {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'device_id', type: 'uuid', unique: true })
  deviceId!: string;

  @OneToOne(() => Device, { onDelete: 'CASCADE', eager: true })
  @JoinColumn({ name: 'device_id' })
  device!: Device;

  @Column({ length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 5, default: 'mqtts' })
  protocol!: MqttProtocol;

  @Column({ length: 253 })
  host!: string;

  @Column({ type: 'integer', default: 8883 })
  port!: number;

  /** WebSocket path (ws/wss only). */
  @Column({ type: 'varchar', length: 120, default: '/mqtt' })
  path!: string;

  @Column({ name: 'client_id', length: 128 })
  clientId!: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  username!: string | null;

  /** AES-256-GCM encrypted; never returned by the API. */
  @Column({ name: 'password_enc', type: 'text', nullable: true, select: false })
  passwordEnc!: string | null;

  /** "SSL Secure": verify the broker certificate chain and hostname. */
  @Column({ name: 'reject_unauthorized', default: true })
  rejectUnauthorized!: boolean;

  @Column({ name: 'certificate_mode', type: 'varchar', length: 12, default: 'ca_signed' })
  certificateMode!: CertificateMode;

  /** PEM CA certificate for self-signed brokers. */
  @Column({ name: 'ca_cert', type: 'text', nullable: true })
  caCert!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  alpn!: string | null;

  @Column({ name: 'mqtt_version', type: 'varchar', length: 5, default: '5.0' })
  mqttVersion!: MqttVersion;

  @Column({ name: 'connect_timeout_sec', type: 'integer', default: 10 })
  connectTimeoutSec!: number;

  @Column({ name: 'keep_alive_sec', type: 'integer', default: 60 })
  keepAliveSec!: number;

  @Column({ name: 'auto_reconnect', default: true })
  autoReconnect!: boolean;

  @Column({ name: 'reconnect_period_ms', type: 'integer', default: 4000 })
  reconnectPeriodMs!: number;

  /** Subscription topics (wildcards + and # allowed). */
  @Column({ type: 'text', array: true })
  topics!: string[];

  @Column({ type: 'smallint', default: 1 })
  qos!: 0 | 1 | 2;

  /** Optional command topic; "{device_id}" is replaced with the device's hardware ID. */
  @Column({ name: 'command_topic', type: 'varchar', length: 255, nullable: true })
  commandTopic!: string | null;

  @Column({ default: true })
  enabled!: boolean;

  @Column({ name: 'last_connected_at', type: 'timestamptz', nullable: true })
  lastConnectedAt!: Date | null;

  @Column({ name: 'last_error', type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
