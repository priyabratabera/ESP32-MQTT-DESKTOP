import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter } from 'events';
import mqtt, { IClientOptions, MqttClient } from 'mqtt';
import { Repository } from 'typeorm';
import { AlertsService } from '../alerts/alerts.service';
import { GeoService } from '../common/geo.service';
import { SecretBoxService } from '../common/secret-box.service';
import { Device, DeviceStatus } from '../devices/device.entity';
import { TelemetryService } from '../telemetry/telemetry.service';
import { BrokerSettingsDto } from './dto/mqtt-connection.dto';
import { MqttConnection } from './mqtt-connection.entity';

export type LinkState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error' | 'disabled';

export interface LinkInfo {
  connectionId: string;
  name: string;
  deviceId: string; // hardware id, e.g. ESP32-001
  state: LinkState;
  error: string | null;
  canCommand: boolean;
  since: string;
}

export interface LiveMessage {
  connectionId: string;
  topic: string;
  payload: unknown;
  valid: boolean;
  receivedAt: string;
}

interface Link {
  conn: MqttConnection;
  client?: MqttClient;
  info: LinkInfo;
  /** Recently seen topic+payload → time, to drop copies delivered once per overlapping subscription. */
  recent?: Map<string, number>;
}

const DUP_WINDOW_MS = 2000;

/** Command topic template: the configured one, else a subscribed topic ending in /commands (e.g. smartsense/ESP32-001/commands). */
export function commandTemplate(conn: Pick<MqttConnection, 'commandTopic' | 'topics'>) {
  return conn.commandTopic || conn.topics.find((t) => /\/commands?$/.test(t) && !/[#+]/.test(t)) || null;
}

const finite = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);

/** Builds MQTT.js options from stored / submitted broker settings. */
export function clientOptions(s: BrokerSettingsDto, password: string | undefined, overrides: Partial<IClientOptions> = {}): { url: string; options: IClientOptions } {
  const ws = s.protocol === 'ws' || s.protocol === 'wss';
  const url = `${s.protocol}://${s.host}:${s.port}${ws ? s.path || '/mqtt' : ''}`;
  const options: IClientOptions = {
    clientId: s.clientId,
    username: s.username || undefined,
    password: password || undefined,
    protocolVersion: s.mqttVersion === '5.0' ? 5 : s.mqttVersion === '3.1' ? 3 : 4,
    connectTimeout: s.connectTimeoutSec * 1000,
    keepalive: s.keepAliveSec,
    reconnectPeriod: s.autoReconnect ? s.reconnectPeriodMs : 0,
    clean: true,
    resubscribe: true,
    rejectUnauthorized: s.rejectUnauthorized,
    ...(s.certificateMode === 'self_signed' && s.caCert ? { ca: s.caCert } : {}),
    ...(s.alpn ? { ALPNProtocols: s.alpn.split(',').map((p) => p.trim()).filter(Boolean) } : {}),
    ...overrides,
  };
  return { url, options };
}

/**
 * Owns one MQTT.js client per enabled device connection. Incoming messages are
 * persisted (telemetry → sensor_readings + alert rules, status → device status)
 * and re-emitted on `events` for the Socket.IO gateway.
 */
@Injectable()
export class MqttManagerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MqttManagerService.name);
  private readonly links = new Map<string, Link>();
  /** Latest telemetry/status per device, replayed to dashboards that connect later. */
  private readonly latest = new Map<string, { telemetry?: LiveMessage; status?: LiveMessage }>();
  readonly events = new EventEmitter();

  constructor(
    @InjectRepository(MqttConnection) private readonly repo: Repository<MqttConnection>,
    @InjectRepository(Device) private readonly devices: Repository<Device>,
    private readonly telemetry: TelemetryService,
    private readonly alerts: AlertsService,
    private readonly secrets: SecretBoxService,
    private readonly geo: GeoService,
  ) {
    this.events.setMaxListeners(50);
  }

  async onApplicationBootstrap() {
    const all = await this.repo.find();
    for (const c of all) await this.start(c.id);
    if (all.length) this.logger.log(`Started ${all.filter((c) => c.enabled).length}/${all.length} MQTT connection(s)`);
  }

  async onModuleDestroy() {
    await Promise.all([...this.links.keys()].map((id) => this.stop(id, false)));
  }

  snapshot() {
    return {
      links: [...this.links.values()].map((l) => l.info),
      messages: [...this.latest.values()].flatMap((v) => [v.status, v.telemetry].filter(Boolean) as LiveMessage[]),
    };
  }

  info(connectionId: string) {
    return this.links.get(connectionId)?.info;
  }

  /** (Re)start the client for a connection using its current DB settings. */
  async start(connectionId: string) {
    await this.stop(connectionId, false);
    const conn = await this.repo
      .createQueryBuilder('c')
      .addSelect('c.passwordEnc')
      .leftJoinAndSelect('c.device', 'device')
      .where('c.id = :id', { id: connectionId })
      .getOne();
    if (!conn) return;

    const link: Link = {
      conn,
      info: {
        connectionId: conn.id,
        name: conn.name,
        deviceId: conn.device.hardwareId,
        state: conn.enabled ? 'connecting' : 'disabled',
        error: null,
        canCommand: false,
        since: new Date().toISOString(),
      },
    };
    this.links.set(conn.id, link);
    if (!conn.enabled) return this.emitState(link);

    let password: string | undefined;
    try {
      password = conn.passwordEnc ? this.secrets.decrypt(conn.passwordEnc) : undefined;
    } catch {
      return this.setState(link, 'error', 'Stored password could not be decrypted (encryption key changed?)');
    }

    const { url, options } = clientOptions(
      { ...conn, username: conn.username, caCert: conn.caCert, alpn: conn.alpn } as BrokerSettingsDto,
      password,
    );
    this.emitState(link);
    const client = mqtt.connect(url, options);
    link.client = client;

    client.on('connect', () => {
      this.setState(link, 'connected', null);
      void this.repo.update({ id: conn.id }, { lastConnectedAt: new Date(), lastError: null });
      client.subscribe(conn.topics, { qos: conn.qos }, (err, granted) => {
        if (err) return this.setState(link, 'error', `Subscribe failed: ${err.message}`);
        const refused = granted?.filter((g) => g.qos === 128).map((g) => g.topic) ?? [];
        if (refused.length) this.setState(link, 'error', `Broker refused subscription: ${refused.join(', ')}`);
      });
    });
    client.on('reconnect', () => this.setState(link, 'reconnecting', link.info.error));
    client.on('close', () => link.info.state !== 'error' && this.setState(link, conn.autoReconnect ? 'reconnecting' : 'disconnected', link.info.error));
    client.on('offline', () => this.setState(link, 'disconnected', link.info.error));
    client.on('error', (err) => {
      const msg = err.message.slice(0, 480);
      this.setState(link, 'error', msg);
      void this.repo.update({ id: conn.id }, { lastError: msg });
    });
    client.on('message', (topic, buf) => void this.handleMessage(link, topic, buf));
  }

  async stop(connectionId: string, forget = true) {
    const link = this.links.get(connectionId);
    if (!link) return;
    link.client?.removeAllListeners();
    link.client?.on('error', () => undefined); // swallow late errors during teardown
    await new Promise<void>((res) => (link.client ? link.client.end(true, {}, () => res()) : res()));
    if (forget) {
      this.links.delete(connectionId);
      this.latest.delete(link.info.deviceId);
      this.events.emit('removed', { connectionId });
    }
  }

  /** Publish a command for a device to its configured command topic. */
  async publish(hardwareId: string, command: Record<string, unknown>) {
    const link = [...this.links.values()].find((l) => l.info.deviceId === hardwareId);
    if (!link) throw new Error(`No MQTT connection configured for ${hardwareId}`);
    const template = commandTemplate(link.conn);
    if (!template) throw new Error('No command topic configured for this device (set one in Device setup)');
    if (!link.client || link.info.state !== 'connected') throw new Error('Broker is not connected');
    const topic = template.replace(/\{device_id\}/g, hardwareId);
    await link.client.publishAsync(topic, JSON.stringify({ device_id: hardwareId, ...command }), { qos: link.conn.qos });
    return { topic };
  }

  /** Try a connection without saving it. Resolves when CONNACK is received. */
  async test(settings: BrokerSettingsDto, password: string | undefined) {
    const started = Date.now();
    const { url, options } = clientOptions(settings, password, {
      reconnectPeriod: 0,
      clientId: `${settings.clientId}-test-${Math.random().toString(16).slice(2, 8)}`.slice(0, 128),
    });
    return new Promise<{ ok: boolean; latencyMs: number; error?: string }>((resolve) => {
      const client = mqtt.connect(url, options);
      const done = (r: { ok: boolean; error?: string }) => {
        client.removeAllListeners();
        client.on('error', () => undefined);
        client.end(true);
        resolve({ ...r, latencyMs: Date.now() - started });
      };
      const timer = setTimeout(() => done({ ok: false, error: `Timed out after ${settings.connectTimeoutSec}s` }), settings.connectTimeoutSec * 1000 + 500);
      client.once('connect', () => (clearTimeout(timer), done({ ok: true })));
      client.once('error', (e) => (clearTimeout(timer), done({ ok: false, error: e.message })));
      client.once('close', () => (clearTimeout(timer), done({ ok: false, error: 'Connection closed by broker' })));
    });
  }

  /* ---------------------------------------------------------------- */

  private setState(link: Link, state: LinkState, error: string | null) {
    if (link.info.state === state && link.info.error === error) return;
    link.info = { ...link.info, state, error, since: new Date().toISOString() };
    this.emitState(link);
  }

  private emitState(link: Link) {
    link.info.canCommand = !!commandTemplate(link.conn) && link.info.state === 'connected';
    this.events.emit('state', link.info);
  }

  private async handleMessage(link: Link, topic: string, buf: Buffer) {
    // Overlapping subscriptions (e.g. "dev/#" and "dev/status") make the broker deliver one publish
    // several times. Identical topic + payload within a short window is the same message.
    const now = Date.now();
    const recent = (link.recent ??= new Map());
    const key = `${topic}\u0000${buf.toString('base64')}`;
    const seen = recent.get(key);
    if (seen !== undefined && now - seen < DUP_WINDOW_MS) return;
    recent.set(key, now);
    if (recent.size > 200) for (const [k, t] of recent) if (now - t >= DUP_WINDOW_MS) recent.delete(k);

    const receivedAt = new Date(now).toISOString();
    let payload: unknown;
    let valid = true;
    try {
      payload = JSON.parse(buf.toString('utf8'));
    } catch {
      payload = buf.toString('utf8').slice(0, 2000);
      valid = false;
    }
    const msg: LiveMessage = { connectionId: link.conn.id, topic, payload, valid, receivedAt };
    this.events.emit('message', msg);
    if (!valid || !payload || typeof payload !== 'object') return;

    const p = payload as Record<string, unknown>;
    const hardwareId = typeof p.device_id === 'string' ? p.device_id : undefined;
    if (!hardwareId) return;
    const slot = this.latest.get(hardwareId) ?? {};
    if (typeof p.status === 'string') slot.status = msg;
    else slot.telemetry = msg;
    this.latest.set(hardwareId, slot);

    try {
      await this.persist(hardwareId, p);
    } catch (e) {
      this.logger.warn(`Could not persist message for ${hardwareId}: ${(e as Error).message}`);
    }
  }

  /** Store data only for devices registered in the database. */
  private async persist(hardwareId: string, p: Record<string, unknown>) {
    const device = await this.devices.findOne({ where: { hardwareId } });
    if (!device) return;

    // our own commands echoed back (we subscribe to the device's topic tree) and command acks are not device status
    if (typeof p.command === 'string') return;

    if (typeof p.status === 'string') {
      const s = p.status.toUpperCase();
      const status = ['OFFLINE', 'DISCONNECTED'].includes(s)
        ? DeviceStatus.OFFLINE
        : (await this.alerts.hasActive(device.id))
          ? DeviceStatus.WARNING
          : DeviceStatus.ONLINE;
      await this.devices.update({ id: device.id }, { status, lastSeenAt: new Date() });
      return;
    }

    const temperature = finite(p.temperature, -55, 125);
    const humidity = finite(p.humidity, 0, 100);
    if (temperature === undefined && humidity === undefined) return;
    const loc = (p.location ?? {}) as Record<string, unknown>;
    const ip = typeof loc.local_ip === 'string' ? loc.local_ip.slice(0, 45) : undefined;
    const place = [loc.city, loc.region, loc.country].filter((v): v is string => typeof v === 'string' && !!v).join(', ').slice(0, 120);

    await this.telemetry.record(device, {
      temperature,
      humidity,
      rssi: finite(p.rssi, -120, 0),
      ipAddress: ip,
    });
    // Keep the human-readable place and its coordinates (offline lookup) in sync with what the device reports.
    if (place && (place !== device.location || device.latitude == null)) {
      const pt = this.geo.resolve({ city: loc.city as string, region: loc.region as string, country: loc.country as string });
      await this.devices.update(
        { id: device.id },
        { location: place, ...(pt && { latitude: pt.latitude, longitude: pt.longitude }) },
      );
    }
  }
}
