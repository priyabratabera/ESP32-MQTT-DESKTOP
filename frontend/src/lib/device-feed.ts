'use client';

/**
 * Device feed — the single integration point between MQTT and the UI.
 *
 * The UI never talks to MQTT directly. Wire your MQTT client like this:
 *
 *   import { deviceFeed } from '@/lib/device-feed';
 *
 *   deviceFeed.setBrokerState('connecting');
 *   client.on('connect', () => deviceFeed.setBrokerState('connected'));
 *   client.on('close',   () => deviceFeed.setBrokerState('disconnected'));
 *   client.on('message', (topic, buf) => deviceFeed.ingest(topic, JSON.parse(buf.toString())));
 *
 *   // Optional — enables the power and LED controls:
 *   deviceFeed.setCommandTransport({
 *     publish: (deviceId, command) => client.publish(`devices/${deviceId}/cmd`, JSON.stringify(command)),
 *   });
 *
 * Message types are detected from their shape, so telemetry and status can share a topic or use separate ones.
 */

import { useSyncExternalStore } from 'react';

/* ----------------------------- Payloads ----------------------------- */

export interface TelemetryPayload {
  sensor_type?: string;
  device_id: string;
  rssi?: number;
  location?: { local_ip?: string; region?: string; country?: string; city?: string };
  humidity?: number;
  temperature?: number;
  timestamp?: number;
  message_id?: number;
  wifi_connected?: boolean;
}

export interface StatusPayload {
  device_id: string;
  status: string;
  message_id?: number;
  timestamp?: number;
}

/** Commands the UI emits. Adjust here to match your firmware's command schema. */
export type DeviceCommand =
  | { device_id: string; command: 'power'; state: 'ACTIVE' | 'STANDBY' }
  | { device_id: string; command: 'led'; led: LedId; state: 'ON' | 'OFF' };

export interface CommandTransport {
  publish: (deviceId: string, command: DeviceCommand) => void | Promise<void>;
}

/* ------------------------------ State ------------------------------- */

export const LEDS = [
  { id: 'red', label: 'Red LED', color: '#f43f5e' },
  { id: 'green', label: 'Green LED', color: '#22c55e' },
  { id: 'blue', label: 'Blue LED', color: '#3b82f6' },
  { id: 'yellow', label: 'Yellow LED', color: '#facc15' },
] as const;
export type LedId = (typeof LEDS)[number]['id'];

export type Switch = { state: 'on' | 'off' | 'unknown'; pending: boolean; error?: string };
export type BrokerState = 'not_configured' | 'connecting' | 'connected' | 'disconnected';

export interface Sample {
  t: number;
  temperature?: number;
  humidity?: number;
}

export interface DeviceState {
  deviceId: string;
  sensorType?: string;
  status?: string;
  statusAt?: number;
  telemetry?: TelemetryPayload;
  telemetryAt?: number;
  lastMessageId?: number;
  deviceTimestamp?: number;
  history: Sample[];
  power: Switch;
  leds: Record<LedId, Switch>;
}

export interface LogEntry {
  seq: number;
  kind: 'telemetry' | 'status' | 'command' | 'rejected';
  topic: string;
  deviceId?: string;
  receivedAt: number;
  payload: unknown;
  note?: string;
}

export interface FeedState {
  broker: BrokerState;
  commandsEnabled: boolean;
  devices: Record<string, DeviceState>;
  order: string[];
  log: LogEntry[];
}

/** No data for this long ⇒ telemetry is considered stale. */
export const STALE_AFTER_MS = 30_000;
const HISTORY_LIMIT = 240;
const LOG_LIMIT = 50;

let state: FeedState = { broker: 'not_configured', commandsEnabled: false, devices: {}, order: [], log: [] };
let transport: CommandTransport | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function emit(next: FeedState) {
  state = next;
  listeners.forEach((l) => l());
}

function blankDevice(deviceId: string): DeviceState {
  const unknown: Switch = { state: 'unknown', pending: false };
  return {
    deviceId,
    history: [],
    power: { ...unknown },
    leds: { red: { ...unknown }, green: { ...unknown }, blue: { ...unknown }, yellow: { ...unknown } },
  };
}

function log(entry: Omit<LogEntry, 'seq' | 'receivedAt'>): LogEntry[] {
  return [{ ...entry, seq: ++seq, receivedAt: Date.now() }, ...state.log].slice(0, LOG_LIMIT);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function upsert(deviceId: string, patch: (d: DeviceState) => DeviceState) {
  const existing = state.devices[deviceId] ?? blankDevice(deviceId);
  return {
    devices: { ...state.devices, [deviceId]: patch(existing) },
    order: state.order.includes(deviceId) ? state.order : [...state.order, deviceId],
  };
}

/** Feed one decoded MQTT message into the store. */
function ingest(topic: string, payload: unknown) {
  const p = payload as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || typeof p.device_id !== 'string' || !p.device_id) {
    emit({ ...state, log: log({ kind: 'rejected', topic, payload, note: 'Missing device_id' }) });
    return;
  }
  const now = Date.now();
  const deviceId = p.device_id;

  if (typeof p.status === 'string') {
    const s = p as unknown as StatusPayload;
    const upper = s.status.toUpperCase();
    emit({
      ...state,
      ...upsert(deviceId, (d) => ({
        ...d,
        status: upper,
        statusAt: now,
        lastMessageId: isNum(s.message_id) ? s.message_id : d.lastMessageId,
        deviceTimestamp: isNum(s.timestamp) ? s.timestamp : d.deviceTimestamp,
        power:
          upper === 'STANDBY' ? { state: 'off', pending: false } : upper === 'ONLINE' || upper === 'ACTIVE' ? { state: 'on', pending: false } : d.power,
      })),
      log: log({ kind: 'status', topic, deviceId, payload }),
    });
    return;
  }

  if (isNum(p.temperature) || isNum(p.humidity)) {
    const t = p as unknown as TelemetryPayload;
    emit({
      ...state,
      ...upsert(deviceId, (d) => ({
        ...d,
        sensorType: t.sensor_type ?? d.sensorType,
        telemetry: { ...d.telemetry, ...t, location: { ...d.telemetry?.location, ...t.location } },
        telemetryAt: now,
        lastMessageId: isNum(t.message_id) ? t.message_id : d.lastMessageId,
        deviceTimestamp: isNum(t.timestamp) ? t.timestamp : d.deviceTimestamp,
        history: [...d.history, { t: now, temperature: t.temperature, humidity: t.humidity }].slice(-HISTORY_LIMIT),
      })),
      log: log({ kind: 'telemetry', topic, deviceId, payload }),
    });
    return;
  }

  emit({ ...state, log: log({ kind: 'rejected', topic, deviceId, payload, note: 'Unrecognised payload shape' }) });
}

async function sendCommand(command: DeviceCommand) {
  const id = command.device_id;
  const key = command.command === 'power' ? 'power' : command.led;
  const setSwitch = (s: Switch) =>
    upsert(id, (d) => (key === 'power' ? { ...d, power: s } : { ...d, leds: { ...d.leds, [key]: s } }));

  if (!transport) return;
  const current = key === 'power' ? state.devices[id]?.power : state.devices[id]?.leds[key as LedId];
  emit({ ...state, ...setSwitch({ state: current?.state ?? 'unknown', pending: true }), log: log({ kind: 'command', topic: 'outgoing', deviceId: id, payload: command }) });
  try {
    await transport.publish(id, command);
    const on = command.state === 'ON' || command.state === 'ACTIVE';
    emit({ ...state, ...setSwitch({ state: on ? 'on' : 'off', pending: false }) });
  } catch (e) {
    emit({ ...state, ...setSwitch({ state: current?.state ?? 'unknown', pending: false, error: (e as Error).message }) });
  }
}

export const deviceFeed = {
  ingest,
  sendCommand,
  setBrokerState(broker: BrokerState) {
    emit({ ...state, broker });
  },
  setCommandTransport(t: CommandTransport | null) {
    transport = t;
    emit({ ...state, commandsEnabled: !!t });
  },
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useDeviceFeed() {
  return useSyncExternalStore(deviceFeed.subscribe, deviceFeed.getState, deviceFeed.getState);
}

// Development aid: paste a payload in the browser console —
//   __deviceFeed.ingest('devices/ESP32-001/telemetry', { ...payload })
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  (window as unknown as { __deviceFeed: typeof deviceFeed }).__deviceFeed = deviceFeed;
}

/* --------------------------- Derived values ------------------------- */

/** Dew point (°C), Magnus–Tetens approximation. */
export function dewPoint(t: number, rh: number) {
  const a = 17.62;
  const b = 243.12;
  const g = Math.log(Math.max(rh, 0.1) / 100) + (a * t) / (b + t);
  return (b * g) / (a - g);
}

/** Heat index / apparent temperature (°C), NOAA Rothfusz regression with the simple formula below 26.7 °C. */
export function heatIndex(t: number, rh: number) {
  const f = (t * 9) / 5 + 32;
  let hi = 0.5 * (f + 61 + (f - 68) * 1.2 + rh * 0.094);
  if ((hi + f) / 2 >= 80) {
    hi = -42.379 + 2.04901523 * f + 10.14333127 * rh - 0.22475541 * f * rh - 0.00683783 * f * f - 0.05481717 * rh * rh +
      0.00122874 * f * f * rh + 0.00085282 * f * rh * rh - 0.00000199 * f * f * rh * rh;
  }
  return ((hi - 32) * 5) / 9;
}

export function comfortFromDewPoint(dp: number): { label: string; tone: 'good' | 'warn' | 'bad' | 'info' } {
  if (dp < 10) return { label: 'Dry', tone: 'info' };
  if (dp < 16) return { label: 'Comfortable', tone: 'good' };
  if (dp < 18) return { label: 'Slightly humid', tone: 'warn' };
  if (dp < 21) return { label: 'Humid', tone: 'warn' };
  return { label: 'Oppressive', tone: 'bad' };
}

export function signalQuality(rssi: number) {
  if (rssi >= -50) return { label: 'Excellent', bars: 4 };
  if (rssi >= -60) return { label: 'Good', bars: 3 };
  if (rssi >= -70) return { label: 'Fair', bars: 2 };
  return { label: 'Weak', bars: 1 };
}
