import { BadRequestException, GatewayTimeoutException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Device } from '../devices/device.entity';
import { LiveMessage, MqttManagerService } from '../mqtt/mqtt-manager.service';

export type PowerCommand = 'TURN_ON' | 'TURN_OFF';
/** Commands the firmware acts on (C++ firmware: main/command_handler.cpp). RESTART reboots the board. */
export type DeviceCommand = PowerCommand | 'RESTART';

/** LEDs on the board (firmware led_controller): red, green, blue, white. */
export const LED_NAMES = ['red', 'green', 'blue', 'white'] as const;
export type LedName = (typeof LED_NAMES)[number];
/** MANUAL: each LED switched individually (default, all off at boot). AUTO: chase loop. SENSOR: reserved. */
export const LED_MODES = ['MANUAL', 'AUTO', 'SENSOR'] as const;
export type LedMode = (typeof LED_MODES)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ExecReply {
  ok: boolean;
  output: string;
  result: string | null;
  error: string | null;
  ms: number | null;
}

@Injectable()
export class DeviceControlService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('DeviceControl');
  private seq = Date.now() % 1_000_000;
  /** EXEC requests waiting for the device's reply, keyed by "<hardwareId>:<message_id>". */
  private readonly waiting = new Map<string, (r: ExecReply) => void>();
  private readonly onMessage = (m: LiveMessage) => {
    const p = m.payload as Record<string, unknown> | null;
    if (!m.valid || !p || typeof p !== 'object' || p.command !== 'EXEC' || p.source === 'dashboard') return;
    const done = this.waiting.get(`${p.device_id}:${p.message_id}`);
    if (!done) return;
    const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? null : JSON.stringify(v));
    done({ ok: p.ok !== false && !p.error, output: str(p.output) ?? '', result: str(p.result), error: str(p.error), ms: typeof p.ms === 'number' ? p.ms : null });
  };

  constructor(
    @InjectRepository(Device) private readonly devices: Repository<Device>,
    private readonly mqtt: MqttManagerService,
  ) {}

  onModuleInit() {
    this.mqtt.events.on('message', this.onMessage);
  }

  onModuleDestroy() {
    this.mqtt.events.off('message', this.onMessage);
  }

  /**
   * Remote REPL: send MicroPython code to the device on its command topic and wait for the reply
   * the firmware publishes (same message_id, "command":"EXEC") on any topic we subscribe to.
   */
  async exec(id: string, code: string, timeoutMs = 15000, requestedBy?: string) {
    const device = await this.resolve(id);
    const messageId = ++this.seq;
    const key = `${device.hardwareId}:${messageId}`;
    const started = Date.now();
    const reply = new Promise<ExecReply | null>((resolve) => {
      const timer = setTimeout(() => (this.waiting.delete(key), resolve(null)), timeoutMs);
      this.waiting.set(key, (r) => (clearTimeout(timer), this.waiting.delete(key), resolve(r)));
    });
    let topic: string;
    try {
      ({ topic } = await this.mqtt.publish(device.hardwareId, {
        command: 'EXEC',
        code,
        message_id: messageId,
        timestamp: Math.floor(started / 1000),
        source: 'dashboard',
      }));
    } catch (e) {
      this.waiting.get(key)?.({ ok: false, output: '', result: null, error: null, ms: null });
      throw this.publishError(e as Error);
    }
    this.log.log(`${requestedBy ?? 'unknown'} → ${device.hardwareId}: EXEC (message ${messageId}, ${code.length} chars)`);
    const r = await reply;
    if (!r) {
      throw new GatewayTimeoutException(
        `${device.hardwareId} did not reply within ${Math.round(timeoutMs / 1000)} s. The code was published to ${topic}; the device must be online and running firmware with the remote console.`,
      );
    }
    return { deviceId: device.id, hardwareId: device.hardwareId, messageId, topic, roundTripMs: Date.now() - started, ...r };
  }

  private async resolve(id: string) {
    const device = await this.devices.findOne({ where: UUID.test(id) ? [{ id }, { hardwareId: id }] : { hardwareId: id } });
    if (!device) throw new NotFoundException(`Device ${id} not found`);
    return device;
  }

  private publishError(e: Error) {
    // configuration problems are the caller's to fix; a down broker is temporary
    return /not connected/i.test(e.message) ? new ServiceUnavailableException(e.message) : new BadRequestException(e.message);
  }

  /**
   * Publish a command to the device's MQTT command topic. `id` is the device UUID or its hardware
   * id (e.g. ESP32-001). Resolves once the broker has accepted the publish (QoS ≥ 1: PUBACK) —
   * the device confirms execution separately on its ack / status topic.
   */
  async sendCommand(id: string, command: DeviceCommand | 'LED' | 'SET_MODE', requestedBy?: string, extra: Record<string, string> = {}) {
    const device = await this.resolve(id);
    const messageId = ++this.seq;
    const sentAt = new Date();
    let topic: string;
    try {
      ({ topic } = await this.mqtt.publish(device.hardwareId, {
        command,
        ...extra,
        message_id: messageId,
        timestamp: Math.floor(sentAt.getTime() / 1000),
        source: 'dashboard',
      }));
    } catch (e) {
      throw this.publishError(e as Error);
    }
    const detail = Object.values(extra).join(' ');
    this.log.log(`${requestedBy ?? 'unknown'} → ${device.hardwareId}: ${command}${detail ? ` ${detail}` : ''} (message ${messageId}) on ${topic}`);
    return { accepted: true, deviceId: device.id, hardwareId: device.hardwareId, command, ...extra, messageId, topic, sentAt: sentAt.toISOString() };
  }
}
