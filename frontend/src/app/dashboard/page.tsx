'use client';

import clsx from 'clsx';
import {
  Activity, CircleSlash, Cpu, Droplets, Gauge, Lightbulb, MapPin, Network, Power, Radio, Repeat, ScanLine, Server, Terminal, Thermometer, Wifi,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArcGauge, Bars, CopyText, CountryGlobe, Esp32Board, LedBulb, PowerControl, ScanReadout, Sparkline, Toggle, ago, useNow,
} from '@/components/device/parts';
import { CombinedRealtimeChart, FullscreenButton, NeonBarGauge, RealtimeChart, useFullscreen } from '@/components/device/classic';
import BenchmarksCard from '@/components/device/Benchmarks';
import RestartControl from '@/components/device/RestartControl';
import { useCurrentUser } from '@/components/dashboard/Shell';
import IdMismatch from '@/components/setup/IdMismatch';
import { PageHeader, Segmented } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import {
  LEDS, SENSOR_LEDS, STALE_AFTER_MS, brokerSummary, chaseLedAt, liveStatus, comfortFromDewPoint, deviceFeed, dewPoint, heatIndex, linkFor, signalQuality, useDeviceFeed,
  type BrokerState, type DeviceState, type LedId, type LedMode, type LinkState, type LogEntry, type Sample, type Switch,
} from '@/lib/device-feed';

/* ------------------------------------------------------------------ */

type Tone = 'good' | 'warn' | 'bad' | 'muted' | 'info';
const TONE: Record<Tone, string> = {
  good: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25',
  warn: 'bg-amber-500/10 text-amber-300 ring-amber-500/25',
  bad: 'bg-rose-500/10 text-rose-300 ring-rose-500/25',
  info: 'bg-brand-500/10 text-brand-300 ring-brand-500/25',
  muted: 'bg-white/[0.04] text-slate-400 ring-white/10',
};
const DOT: Record<Tone, string> = { good: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-rose-400', info: 'bg-brand-400', muted: 'bg-slate-500' };

function Pill({ tone, children, pulse }: { tone: Tone; children: React.ReactNode; pulse?: boolean }) {
  return (
    <span className={clsx('chip', TONE[tone])}>
      <span className="relative flex h-1.5 w-1.5">
        {pulse && <span className={clsx('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', DOT[tone])} />}
        <span className={clsx('relative inline-flex h-1.5 w-1.5 rounded-full', DOT[tone])} />
      </span>
      {children}
    </span>
  );
}

const LINK: Record<LinkState, { label: string; tone: Tone }> = {
  connecting: { label: 'Connecting', tone: 'warn' },
  connected: { label: 'Connected', tone: 'good' },
  reconnecting: { label: 'Reconnecting', tone: 'warn' },
  disconnected: { label: 'Disconnected', tone: 'bad' },
  error: { label: 'Error', tone: 'bad' },
  disabled: { label: 'Disabled', tone: 'muted' },
};

const BROKER: Record<BrokerState, { label: string; tone: Tone }> = {
  not_configured: { label: 'MQTT not connected', tone: 'muted' },
  connecting: { label: 'Connecting to MQTT…', tone: 'warn' },
  connected: { label: 'MQTT connected', tone: 'good' },
  disconnected: { label: 'MQTT disconnected', tone: 'bad' },
};

/**
 * The four LED switches. In AUTO mode the lit LED follows the device's chase clock (re-synced on every
 * heartbeat) and re-renders exactly at each step, so the dashboard matches the board in real time.
 */
function LedCards({ d, controlsDisabled }: { d?: DeviceState; controlsDisabled: boolean }) {
  const ledMode = d?.ledMode;
  const manual = !ledMode || ledMode === 'MANUAL';
  const chase = ledMode === 'AUTO' ? d?.chase : undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!chase) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const intoStep = (((t - chase.startedAt) % chase.stepMs) + chase.stepMs) % chase.stepMs;
      timer = setTimeout(tick, chase.stepMs - intoStep + 5); // just after the next step
    };
    tick();
    return () => clearTimeout(timer);
  }, [chase]);
  const lit = chase ? chaseLedAt(chase, now) : null;

  // SENSOR mode: the LEDs the device reports as blinking blink here too
  const sensor = ledMode === 'SENSOR' ? d?.sensorLeds : undefined;
  const blinking = sensor?.blink ?? [];
  const [blinkTick, setBlinkTick] = useState(0);
  const blinkOn = blinkTick % 2 === 0;
  const blinkKey = blinking.join(',');
  const periodMs = sensor?.periodMs ?? 500;
  useEffect(() => {
    if (!blinkKey) return;
    const id = setInterval(() => setBlinkTick((n) => n + 1), periodMs);
    return () => clearInterval(id);
  }, [blinkKey, periodMs]);
  const reason = (id: LedId) => {
    for (const metric of ['temperature', 'humidity'] as const) {
      const map = SENSOR_LEDS[metric];
      if (map.above === id && sensor?.[metric] === 'ABOVE') return `${metric} above benchmark`;
      if (map.below === id && sensor?.[metric] === 'BELOW') return `${metric} below benchmark`;
    }
    return null;
  };

  return (
    <>
      {LEDS.map((led) => {
        const reported = d?.leds[led.id] ?? { state: 'unknown' as const, pending: false };
        const isBlinking = !!sensor && blinking.includes(led.id);
        const sw: Switch = lit
          ? { state: lit === led.id ? 'on' : 'off', pending: false }
          : sensor
            ? { state: isBlinking && blinkOn ? 'on' : 'off', pending: false }
            : reported;
        const why = isBlinking ? reason(led.id) : null;
        return (
          <div
            key={led.id}
            className={clsx('flex items-center gap-4 rounded-xl border p-4 transition', sw.state === 'on' ? 'bg-white/[0.04]' : 'border-white/[0.06] bg-white/[0.015]')}
            style={sw.state === 'on' ? { borderColor: `${led.color}55`, boxShadow: `0 0 28px -14px ${led.color}` } : undefined}
          >
            <LedBulb color={led.color} state={sw.state} />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-100">{led.label}</p>
              <p className={clsx('text-xs', sw.error ? 'text-rose-300' : 'text-slate-500')}>
                {isBlinking ? <span className="font-medium text-amber-200">Blinking</span> : (sw.error ?? (sw.pending ? 'Sending…' : sw.state === 'on' ? 'On' : sw.state === 'off' ? 'Off' : 'State unknown'))}
                {!manual && <span className="text-slate-400"> · {why ?? (ledMode === 'AUTO' ? 'Auto mode' : 'Sensor mode')}</span>}
              </p>
            </div>
            <Toggle
              sw={sw}
              label={`${led.label} ${sw.state === 'on' ? 'on' : 'off'}`}
              disabled={controlsDisabled || !manual || !!d?.ledModePending}
              onChange={(on) => d && deviceFeed.sendCommand({ device_id: d.deviceId, command: 'led', led: led.id, state: on ? 'ON' : 'OFF' })}
            />
          </div>
        );
      })}
    </>
  );
}

/** Extra switches beside the LEDs; at most one is on. Both off = MANUAL (each LED follows its own switch). */
const MODE_CARDS: { mode: Exclude<LedMode, 'MANUAL'>; label: string; icon: typeof Repeat; on: string; off: string }[] = [
  { mode: 'AUTO', label: 'Auto mode', icon: Repeat, on: 'On · LEDs light in turn', off: 'Off' },
  { mode: 'SENSOR', label: 'Sensor mode', icon: ScanLine, on: 'On · LEDs blink against the benchmarks', off: 'Off' },
];

function telemetryState(d: DeviceState | undefined, now: number): { label: string; tone: Tone } {
  const fault = d?.sensorFault;
  if (fault && (!d?.telemetryAt || d.telemetryAt < fault.at)) {
    return { label: `${fault.sensor ?? 'Sensor'} not responding${fault.failures ? ` · ${fault.failures} failed reads` : ''}`, tone: 'bad' };
  }
  if (!d?.telemetryAt) return { label: 'Waiting for data', tone: 'muted' };
  return now - d.telemetryAt <= STALE_AFTER_MS ? { label: 'Receiving data', tone: 'good' } : { label: `Stale · ${ago(d.telemetryAt, now)}`, tone: 'warn' };
}

function statusTone(status?: string): Tone {
  if (!status) return 'muted';
  if (['ONLINE', 'ACTIVE'].includes(status)) return 'good';
  if (['STANDBY', 'SLEEP', 'IDLE'].includes(status)) return 'warn';
  if (['OFFLINE', 'ERROR', 'DISCONNECTED'].includes(status)) return 'bad';
  return 'info';
}

type View = 'cards' | 'classic';
const VIEW_KEY = 'so.liveView';
const DECIMALS = 3;

interface DeviceRecord {
  id: string;
  hardwareId: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  benchmarkTemperature?: number | null;
  benchmarkHumidity?: number | null;
}
interface ReadingRow { temperature: number | null; humidity: number | null; recordedAt: string }

const round3 = (v: number | null) => (v === null ? undefined : Math.round(v * 1000) / 1000);

/** Readings from the last 2 minutes (same window as the classic charts). */
function recentValues(d: DeviceState | undefined, field: 'temperature' | 'humidity', now: number) {
  return (d?.history ?? []).filter((x) => x.t >= now - 120_000 && typeof x[field] === 'number').map((x) => x[field] as number);
}

function stats(values: number[]) {
  if (!values.length) return null;
  return { min: Math.min(...values), max: Math.max(...values), avg: values.reduce((a, b) => a + b, 0) / values.length };
}

/* ------------------------------------------------------------------ */

export default function LiveDevicePage() {
  const feed = useDeviceFeed();
  const now = useNow();
  const isAdmin = useCurrentUser()?.role === 'admin';
  const [selected, setSelected] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  // configured devices first, then any other device_id seen on a wildcard topic
  const ids = useMemo(() => {
    const configured = Object.values(feed.links).map((l) => l.deviceId);
    return [...new Set([...configured, ...feed.order])];
  }, [feed.links, feed.order]);
  // default: first configured device that has data, else the first configured one
  const id = selected && ids.includes(selected) ? selected : (ids.find((x) => feed.devices[x] && Object.values(feed.links).some((l) => l.deviceId === x)) ?? ids[0]);
  const d = id ? feed.devices[id] : undefined;
  const link = linkFor(feed, id);

  // Dashboard layout: remembered per browser.
  const [view, setView] = useState<View>('cards');
  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === 'cards' || v === 'classic') setView(v);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const changeView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignore */
    }
  };

  // Registered device record: display name + coordinates resolved by the API.
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => api<DeviceRecord[]>('devices'), refetchInterval: 60_000 });
  const record = devices.data?.find((x) => x.hardwareId === id);
  // The red "live" dot is shown only while the device is online: an ONLINE/ACTIVE status, or —
  // when the firmware sends no status — telemetry received within the stale window.
  // shown status: OFFLINE as soon as the device goes silent (power cut), not only when the broker says so
  const status = liveStatus(d, now);
  const deviceLive = status ? statusTone(status) === 'good' : !!d?.telemetryAt && now - d.telemetryAt <= STALE_AFTER_MS;
  const hasCoords = record?.latitude != null && record?.longitude != null;
  const marker = hasCoords && deviceLive ? { lat: record!.latitude!, lon: record!.longitude! } : undefined;

  // Pre-fill trends with the last readings stored in PostgreSQL so charts aren't empty after a refresh.
  const recent = useQuery({
    queryKey: ['recent-readings', record?.id],
    enabled: !!record?.id,
    staleTime: Infinity,
    queryFn: () => api<ReadingRow[]>(`telemetry/latest?limit=200&deviceId=${record!.id}`),
  });
  useEffect(() => {
    if (!id || !recent.data) return;
    deviceFeed.seedHistory(
      id,
      // DB columns are float32 (`real`): round away representation noise like 55.600004
      recent.data.map((r) => ({ t: Date.parse(r.recordedAt), temperature: round3(r.temperature), humidity: round3(r.humidity) })),
    );
  }, [id, recent.data]);
  const t = d?.telemetry;
  const loc = t?.location;
  const tele = telemetryState(d, now);
  const broker = BROKER[brokerSummary(feed)];
  const linkView = link ? LINK[link.state] : { label: 'Not configured', tone: 'muted' as Tone };
  const live = tele.tone === 'good';
  const canCommand = !!link?.canCommand;
  const controlsDisabled = !canCommand || !d;
  const ledMode = d?.ledMode;

  const tempStats = useMemo(() => stats(d?.history.flatMap((s) => (typeof s.temperature === 'number' ? [s.temperature] : [])) ?? []), [d?.history]);
  const humStats = useMemo(() => stats(d?.history.flatMap((s) => (typeof s.humidity === 'number' ? [s.humidity] : [])) ?? []), [d?.history]);

  const climate = t?.temperature !== undefined && t?.humidity !== undefined
    ? { dp: dewPoint(t.temperature, t.humidity), hi: heatIndex(t.temperature, t.humidity) }
    : null;
  const comfort = climate ? comfortFromDewPoint(climate.dp) : null;
  const signal = typeof t?.rssi === 'number' ? signalQuality(t.rssi) : null;
  const mode = d?.power.state === 'on' ? 'Active mode' : d?.power.state === 'off' ? 'Standby mode' : 'Mode unknown';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live device"
        subtitle={id ? `Streaming ${id} over MQTT · updates as messages arrive` : 'Real-time view of your ESP32 over MQTT'}
        actions={
          <>
            {ids.length > 1 && (
              <select className="input h-9 w-auto py-0 text-[13px]" value={id} onChange={(e) => setSelected(e.target.value)} aria-label="Device">
                {ids.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            )}
            <Segmented
              label="Dashboard view"
              value={view}
              onChange={changeView}
              options={[{ value: 'cards', label: 'Cards' }, { value: 'classic', label: 'Classic' }] as const}
            />
            <Pill tone={broker.tone} pulse={broker.tone === 'good' || broker.tone === 'warn'}>{broker.label}</Pill>
          </>
        }
      />

      {Object.values(feed.links).map((l) => (
        <IdMismatch key={l.connectionId} link={l} />
      ))}

      {view === 'classic' ? (
        <>
          {/* compact device strip */}
          <div className="card flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 text-sm">
            <span className="font-mono text-base font-semibold text-white">{id ?? 'No device yet'}</span>
            {d?.sensorType && <span className="chip bg-accent-500/10 text-accent-300 ring-accent-400/30">{d.sensorType}</span>}
            <Pill tone={statusTone(status)} pulse={statusTone(status) === 'good'}>{status ?? 'No status yet'}</Pill>
            <span className="flex items-center gap-1.5 text-slate-400"><MapPin className="h-3.5 w-3.5" />{loc?.city ? [loc.city, loc.country].filter(Boolean).join(', ') : '—'}</span>
            <span className="text-slate-400">Last message <span className="text-slate-200">{ago(Math.max(d?.telemetryAt ?? 0, d?.statusAt ?? 0) || undefined, now)}</span></span>
            <span className="ml-auto flex flex-wrap items-center gap-3">
              <RestartControl device={d} hardwareId={id} online={deviceLive && !controlsDisabled} isAdmin={isAdmin} compact />
              <Pill tone={tele.tone} pulse={tele.tone === 'good'}>{tele.label}</Pill>
            </span>
          </div>

          <section className="grid gap-3 rounded-xl bg-[#e7e9ee] p-3 lg:grid-cols-[minmax(0,2.6fr)_minmax(0,1fr)]">
            <div className="h-[340px]">
              <RealtimeChart title="Temperature" seriesName="Temperature, °C" samples={d?.history ?? []} field="temperature" digits={DECIMALS} />
            </div>
            <div className="h-[340px]">
              <NeonBarGauge
                label="Temperature °C"
                value={t?.temperature}
                min={-40}
                max={d?.sensorType === 'DHT22' ? 80 : 125}
                minSpan={4}
                history={recentValues(d, 'temperature', now)}
                updatedAt={d?.telemetryAt}
                fill={['#c084fc', '#f0abfc']}
                digits={DECIMALS}
              />
            </div>
            <div className="h-[340px]">
              <RealtimeChart title="Humidity Level" seriesName="Humidity, %" samples={d?.history ?? []} field="humidity" digits={DECIMALS} />
            </div>
            <div className="h-[340px]">
              <NeonBarGauge
                label="Humidity %"
                value={t?.humidity}
                min={0}
                max={100}
                minSpan={6}
                history={recentValues(d, 'humidity', now)}
                updatedAt={d?.telemetryAt}
                fill={['#2563eb', '#60a5fa']}
                digits={DECIMALS}
              />
            </div>
            <div className="h-[460px] lg:col-span-2">
              <CombinedRealtimeChart samples={d?.history ?? []} digits={2} />
            </div>
          </section>
        </>
      ) : (
      <>
      {/* ---------------- Device hero + location ---------------- */}
      <section className="grid gap-4 xl:grid-cols-3">
        <div className="card relative overflow-hidden xl:col-span-2">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-500/10 blur-3xl" />
          <div className="relative flex h-full flex-col gap-6 p-6 sm:flex-row sm:items-center">
            <div className={clsx('relative mx-auto h-40 w-28 shrink-0 rounded-2xl border p-2 transition sm:mx-0', live ? 'border-brand-400/30 bg-brand-500/[0.06] shadow-[0_0_40px_-12px_rgba(45,212,191,.6)]' : 'border-white/10 bg-white/[0.02]')}>
              <Esp32Board live={live} />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-2xl font-semibold tracking-tight text-white">{id ?? 'No device yet'}</h2>
                {d?.sensorType && <span className="chip bg-accent-500/10 text-accent-300 ring-accent-400/30">{d.sensorType}</span>}
                <Pill tone={statusTone(status)} pulse={statusTone(status) === 'good'}>{status ?? 'No status yet'}</Pill>
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-400">
                <MapPin className="h-3.5 w-3.5" />
                {loc?.city ? [loc.city, loc.country].filter(Boolean).join(', ') : 'Location not reported yet'}
                <span className="mx-1 text-slate-600">·</span>
                <span className={clsx(d?.power.state === 'on' ? 'text-brand-300' : d?.power.state === 'off' ? 'text-amber-300' : 'text-slate-500')}>{mode}</span>
              </p>

              {!id && (
                <p className="mt-3 max-w-lg text-sm text-slate-400">
                  Add a device and its MQTT broker credentials in{' '}
                  <Link href="/dashboard/setup" className="font-medium text-brand-300 hover:text-brand-200">Device setup</Link>
                  . Live data appears here as soon as the broker delivers the first message.
                </p>
              )}
              {id && !d && (
                <p className="mt-3 max-w-lg text-sm text-slate-400">
                  {link?.state === 'connected'
                    ? 'Subscribed and waiting for the first telemetry or status message from the device…'
                    : link?.error ?? 'Connecting to the MQTT broker…'}
                </p>
              )}

              <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500">Last message</dt>
                  <dd className="mt-0.5 text-slate-100">{ago(Math.max(d?.telemetryAt ?? 0, d?.statusAt ?? 0) || undefined, now)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500">Message #</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-slate-100">{d?.lastMessageId?.toLocaleString() ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500">Signal</dt>
                  <dd className="mt-1 flex items-center gap-2 text-slate-100">
                    {signal ? (
                      <>
                        <Bars count={signal.bars} tone={signal.bars >= 3 ? 'bg-emerald-400' : signal.bars === 2 ? 'bg-amber-400' : 'bg-rose-400'} />
                        <span className="font-mono text-xs tabular-nums">{t!.rssi} dBm</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500">Device clock</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-slate-100" title="Raw timestamp field from the payload">
                    {d?.deviceTimestamp?.toLocaleString() ?? '—'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-col items-center gap-4">
              <PowerControl
                sw={d?.power ?? { state: 'unknown', pending: false }}
                disabled={controlsDisabled}
                onToggle={() => d && deviceFeed.sendCommand({ device_id: d.deviceId, command: 'power', state: d.power.state === 'on' ? 'OFF' : 'ON' })}
              />
              <RestartControl device={d} hardwareId={id} online={deviceLive && !controlsDisabled} isAdmin={isAdmin} />
            </div>
          </div>
        </div>

        <div className="card flex flex-col">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><MapPin className="h-4 w-4 text-brand-300" /> Location & network</h2>
            {loc?.country && <span className="text-xs text-slate-500">{loc.country}</span>}
          </div>
          <div className="flex flex-1 flex-col gap-3 px-5 pb-5 pt-4">
            {/* HUD read-out: reserved row, so it never overlaps the globe or the details */}
            <div className="flex min-h-[48px] items-start">
              <ScanReadout locked={locked && !!marker} name={record?.name || id || 'Device'} active={!!marker} offline={hasCoords && !deviceLive} />
            </div>
            <div className="flex flex-1 items-center gap-5">
            <div className="h-32 w-32 shrink-0">
              <CountryGlobe country={loc?.country} size={160} marker={marker} onLockChange={setLocked} />
            </div>
            <dl className="min-w-0 flex-1 space-y-2.5 text-sm">
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-slate-500">City</dt>
                <dd className="truncate text-slate-100">{loc?.city ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-slate-500">Region</dt>
                <dd className="text-slate-100">{loc?.region ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-slate-500">Local IP</dt>
                <dd><CopyText value={loc?.local_ip} /></dd>
              </div>
            </dl>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Climate ---------------- */}
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[
          { key: 'temperature' as const, title: 'Temperature', icon: Thermometer, iconTone: 'text-orange-300', unit: '°C', value: t?.temperature, min: 0, max: 50, ticks: [0, 10, 20, 30, 40, 50], stops: ['#3b82f6', '#2dd4bf', '#e9c46a', '#f43f5e'], s: tempStats, spark: '#e9c46a' },
          { key: 'humidity' as const, title: 'Humidity', icon: Droplets, iconTone: 'text-sky-300', unit: '% RH', value: t?.humidity, min: 0, max: 100, ticks: [0, 25, 50, 75, 100], stops: ['#e9c46a', '#2dd4bf', '#3b82f6'], s: humStats, spark: '#3b82f6' },
        ].map((g) => (
          <ClimateCard key={g.key} g={g} tele={tele} samples={d?.history ?? []} />
        ))}

        <div className="card md:col-span-2 xl:col-span-1">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><Gauge className="h-4 w-4 text-brand-300" /> Comfort</h2>
            {comfort && <Pill tone={comfort.tone === 'good' ? 'good' : comfort.tone === 'bad' ? 'bad' : comfort.tone === 'warn' ? 'warn' : 'info'}>{comfort.label}</Pill>}
          </div>
          <div className="space-y-5 p-5">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Feels like</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-white">{climate ? climate.hi.toFixed(1) : '—'}<span className="ml-1 text-sm font-normal text-slate-400">°C</span></p>
                <p className="mt-1 text-[11px] text-slate-500">Heat index</p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Dew point</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-white">{climate ? climate.dp.toFixed(1) : '—'}<span className="ml-1 text-sm font-normal text-slate-400">°C</span></p>
                <p className="mt-1 text-[11px] text-slate-500">Condensation point</p>
              </div>
            </div>
            <div>
              <div className="relative h-2.5 rounded-full" style={{ background: 'linear-gradient(90deg,#3b82f6 0%,#2dd4bf 38%,#22c55e 55%,#e9c46a 72%,#f43f5e 100%)' }}>
                {climate && (
                  <span
                    className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink-900 shadow transition-all duration-700"
                    style={{ left: `${Math.min(100, Math.max(0, (climate.dp / 26) * 100))}%` }}
                    aria-label={`Dew point ${climate.dp.toFixed(1)} °C`}
                  />
                )}
              </div>
              <div className="mt-1.5 flex justify-between text-[10px] uppercase tracking-wider text-slate-500">
                <span>Dry</span><span>Comfortable</span><span>Humid</span><span>Oppressive</span>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">Derived on the dashboard from the live temperature and humidity readings.</p>
          </div>
        </div>
      </section>

      {/* ---------------- Components + link health ---------------- */}
      <section className="grid gap-4 xl:grid-cols-3">
        <div className="card flex flex-col xl:col-span-2">
          <div className="card-header">
            <div>
              <h2 className="card-title flex items-center gap-2"><Lightbulb className="h-4 w-4 text-accent-300" /> Connected components</h2>
              <p className="card-subtitle">
                {canCommand
                  ? 'Toggle to publish a command to the device'
                  : link && link.state === 'connected'
                    ? 'Read-only — set a command topic in Device setup to enable control'
                    : 'Read-only until the broker connection is up'}
              </p>
            </div>
          </div>
          <div className="grid flex-1 auto-rows-fr gap-3 p-5 sm:grid-cols-2">
            <LedCards d={d} controlsDisabled={controlsDisabled} />
            {MODE_CARDS.map((m) => {
              const active = (d?.ledModePending ?? ledMode) === m.mode;
              const sw: Switch = { state: ledMode ? (active ? 'on' : 'off') : 'unknown', pending: !!d?.ledModePending };
              return (
                <div
                  key={m.mode}
                  className={clsx('flex items-center gap-4 rounded-xl border p-4 transition', active ? 'border-brand-400/40 bg-brand-500/[0.06]' : 'border-white/[0.06] bg-white/[0.015]')}
                >
                  <span className={clsx('flex h-12 w-9 shrink-0 items-center justify-center', active ? 'text-brand-300' : 'text-slate-500')}>
                    <m.icon className={clsx('h-7 w-7', active && m.mode === 'AUTO' && 'motion-safe:animate-spin [animation-duration:4s]')} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-100">{m.label}</p>
                    <p className="text-xs text-slate-500">
                      {d?.ledModePending === m.mode ? 'Sending…' : !ledMode ? 'State unknown' : active ? m.on : m.off}
                    </p>
                  </div>
                  <Toggle
                    sw={sw}
                    label={`${m.label} ${active ? 'on' : 'off'}`}
                    disabled={controlsDisabled}
                    onChange={(on) => d && deviceFeed.sendCommand({ device_id: d.deviceId, command: 'mode', mode: on ? m.mode : 'MANUAL' })}
                  />
                </div>
              );
            })}
            {d?.ledModeError && <p className="text-xs text-rose-300 sm:col-span-2">{d.ledModeError}</p>}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><Activity className="h-4 w-4 text-brand-300" /> Link health</h2>
          </div>
          <ul className="divide-y divide-white/[0.05]">
            {[
              { icon: Cpu, label: 'Device status', v: status ?? 'No status yet', tone: statusTone(status) },
              { icon: Power, label: 'ESP32 mode', v: mode.replace(' mode', ''), tone: (d?.power.state === 'on' ? 'good' : d?.power.state === 'off' ? 'warn' : 'muted') as Tone },
              { icon: Wifi, label: 'Wi-Fi', v: t?.wifi_connected === undefined ? 'Unknown' : t.wifi_connected ? 'Connected' : 'Disconnected', tone: (t?.wifi_connected === undefined ? 'muted' : t.wifi_connected ? 'good' : 'bad') as Tone },
              { icon: Server, label: 'MQTT broker', v: linkView.label, tone: linkView.tone, title: link?.error ?? undefined },
              { icon: Radio, label: 'Telemetry', v: tele.tone === 'good' ? 'Running' : tele.label, tone: tele.tone },
              { icon: Network, label: 'Signal', v: signal ? `${signal.label} · ${t!.rssi} dBm` : 'Unknown', tone: (signal ? (signal.bars >= 3 ? 'good' : signal.bars === 2 ? 'warn' : 'bad') : 'muted') as Tone },
              { icon: canCommand ? Terminal : CircleSlash, label: 'Remote commands', v: canCommand ? 'Enabled' : 'Not available', tone: (canCommand ? 'good' : 'muted') as Tone },
            ].map((row) => (
              <li key={row.label} className="flex items-center justify-between gap-3 px-5 py-3" title={'title' in row ? (row.title as string | undefined) : undefined}>
                <span className="flex items-center gap-2.5 text-sm text-slate-300"><row.icon className="h-4 w-4 text-slate-500" /> {row.label}</span>
                <Pill tone={row.tone}>{row.v}</Pill>
              </li>
            ))}
          </ul>
        </div>
      </section>

      </>
      )}

      {/* ---------------- Sensor benchmarks (both views) ---------------- */}
      <BenchmarksCard
        hardwareId={id}
        device={d}
        saved={{ temperature: record?.benchmarkTemperature ?? null, humidity: record?.benchmarkHumidity ?? null }}
      />

      {/* ---------------- Message stream ---------------- */}
      <MessageStream entries={feed.log} now={now} />
    </div>
  );
}

interface ClimateSpec {
  key: 'temperature' | 'humidity';
  title: string;
  icon: React.ElementType;
  iconTone: string;
  unit: string;
  value?: number;
  min: number;
  max: number;
  ticks: number[];
  stops: string[];
  s: { min: number; max: number; avg: number } | null;
  spark: string;
}

/** Temperature / humidity card. Full screen swaps the sparkline for a large session chart beside the dial. */
function ClimateCard({ g, tele, samples }: { g: ClimateSpec; tele: { label: string; tone: Tone }; samples: Sample[] }) {
  const fs = useFullscreen<HTMLDivElement>();
  const statsRow = (
    <dl className={clsx('grid grid-cols-3 text-center', fs.full ? 'gap-4 text-sm' : 'border-t border-white/[0.06] py-3 text-xs')}>
      {(['min', 'avg', 'max'] as const).map((k) => (
        <div key={k} className={fs.full ? 'rounded-xl border border-white/[0.06] bg-white/[0.02] py-3' : undefined}>
          <dt className="uppercase tracking-wider text-slate-500">{k}</dt>
          <dd className={clsx('mt-0.5 font-mono tabular-nums text-slate-200', fs.full && 'text-xl')}>{g.s ? g.s[k].toFixed(DECIMALS) : '—'}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div ref={fs.ref} className={clsx('card flex flex-col', fs.full && 'rounded-none border-0 !bg-ink-950')}>
      <div className="card-header relative pr-12">
        <h2 className={clsx('card-title flex items-center gap-2', fs.full && 'text-lg')}><g.icon className={clsx('h-4 w-4', g.iconTone)} /> {g.title}</h2>
        <Pill tone={tele.tone} pulse={tele.tone === 'good'}>{tele.label}</Pill>
        <FullscreenButton full={fs.full} onClick={fs.toggle} dark />
      </div>
      {fs.full ? (
        <div className="grid flex-1 gap-6 p-6 lg:grid-cols-[minmax(280px,1fr)_3fr]">
          <div className="flex flex-col justify-center gap-6">
            <div className="mx-auto aspect-[200/170] w-full max-w-[420px]">
              <ArcGauge value={g.value} min={g.min} max={g.max} unit={g.unit} ticks={g.ticks} stops={g.stops} digits={DECIMALS} />
            </div>
            {statsRow}
          </div>
          <div className="flex min-h-[320px] flex-col rounded-xl border border-white/[0.06] bg-white/[0.015] p-3">
            <p className="px-2 pt-1 text-xs text-slate-400">This session · up to the last 30 minutes · gaps show when the device was offline</p>
            <div className="flex-1">
              <RealtimeChart title={g.title} seriesName={`${g.title}, ${g.unit}`} samples={samples} field={g.key} color={g.spark} windowMs={30 * 60_000} digits={DECIMALS} dark framed={false} />
            </div>
          </div>
        </div>
      ) : (
        <div className="px-5 pt-3">
          <div className="mx-auto h-44 max-w-[260px]">
            <ArcGauge value={g.value} min={g.min} max={g.max} unit={g.unit} ticks={g.ticks} stops={g.stops} digits={DECIMALS} />
          </div>
          <Sparkline samples={samples} field={g.key} color={g.spark} />
          {statsRow}
        </div>
      )}
    </div>
  );
}

function MessageStream({ entries, now }: { entries: LogEntry[]; now: number }) {
  const KIND: Record<LogEntry['kind'], Tone> = { telemetry: 'info', status: 'good', command: 'warn', sensor: 'bad', rejected: 'bad' };
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title flex items-center gap-2"><Terminal className="h-4 w-4 text-brand-300" /> Message stream</h2>
          <p className="card-subtitle">Latest MQTT messages received and commands sent · click a row for the raw payload</p>
        </div>
        <span className="font-mono text-xs text-slate-500">{entries.length} in buffer</span>
      </div>
      {entries.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-10 text-center">
          <Radio className="h-6 w-6 text-slate-500" />
          <p className="mt-3 text-sm font-medium text-slate-200">No messages yet</p>
          <p className="mt-1 max-w-md text-xs text-slate-500">Messages appear here the moment the MQTT subscription delivers them.</p>
        </div>
      ) : (
        <ul className="max-h-[420px] divide-y divide-white/[0.04] overflow-auto">
          {entries.map((e) => {
            const p = e.payload as { message_id?: number } | null;
            return (
              <li key={e.seq}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-2.5 text-xs hover:bg-white/[0.02]">
                    <span className="w-20 shrink-0 font-mono tabular-nums text-slate-400">{new Date(e.receivedAt).toLocaleTimeString()}</span>
                    <span className="w-24 shrink-0"><Pill tone={KIND[e.kind]}>{e.kind}</Pill></span>
                    <span className="min-w-0 flex-1 truncate font-mono text-slate-300">{e.topic}</span>
                    <span className="hidden font-mono text-slate-500 sm:inline">{e.deviceId ?? '—'}</span>
                    <span className="hidden w-16 text-right font-mono tabular-nums text-slate-500 md:inline">{p?.message_id !== undefined ? `#${p.message_id}` : ''}</span>
                    <span className="hidden w-16 text-right text-slate-500 lg:inline">{ago(e.receivedAt, now)}</span>
                  </summary>
                  <pre className="mx-5 mb-3 overflow-x-auto rounded-lg border border-white/[0.06] bg-ink-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                    {e.note ? `// ${e.note}\n` : ''}
                    {JSON.stringify(e.payload, null, 2)}
                  </pre>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
