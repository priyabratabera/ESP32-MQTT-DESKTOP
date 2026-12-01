'use client';

import clsx from 'clsx';
import {
  Activity, CircleSlash, Cpu, Droplets, Gauge, Lightbulb, MapPin, Network, Power, Radio, Server, Terminal, Thermometer, Wifi,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ArcGauge, Bars, CopyText, CountryGlobe, Esp32Board, LedBulb, PowerControl, Sparkline, Toggle, ago, useNow,
} from '@/components/device/parts';
import { PageHeader } from '@/components/ui/primitives';
import {
  LEDS, STALE_AFTER_MS, comfortFromDewPoint, deviceFeed, dewPoint, heatIndex, signalQuality, useDeviceFeed,
  type BrokerState, type DeviceState, type LogEntry,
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

const BROKER: Record<BrokerState, { label: string; tone: Tone }> = {
  not_configured: { label: 'MQTT not connected', tone: 'muted' },
  connecting: { label: 'Connecting to MQTT…', tone: 'warn' },
  connected: { label: 'MQTT connected', tone: 'good' },
  disconnected: { label: 'MQTT disconnected', tone: 'bad' },
};

function telemetryState(d: DeviceState | undefined, now: number): { label: string; tone: Tone } {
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

function stats(values: number[]) {
  if (!values.length) return null;
  return { min: Math.min(...values), max: Math.max(...values), avg: values.reduce((a, b) => a + b, 0) / values.length };
}

/* ------------------------------------------------------------------ */

export default function LiveDevicePage() {
  const feed = useDeviceFeed();
  const now = useNow();
  const [selected, setSelected] = useState<string | null>(null);
  const id = selected && feed.devices[selected] ? selected : feed.order[0];
  const d = id ? feed.devices[id] : undefined;
  const t = d?.telemetry;
  const loc = t?.location;
  const tele = telemetryState(d, now);
  const broker = BROKER[feed.broker];
  const live = tele.tone === 'good';
  const controlsDisabled = !feed.commandsEnabled || !d;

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
        subtitle={d ? `Streaming ${d.deviceId} over MQTT · updates as messages arrive` : 'Real-time view of your ESP32 over MQTT'}
        actions={
          <>
            {feed.order.length > 1 && (
              <select className="input h-9 w-auto py-0 text-[13px]" value={id} onChange={(e) => setSelected(e.target.value)} aria-label="Device">
                {feed.order.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            )}
            <Pill tone={broker.tone} pulse={feed.broker === 'connected' || feed.broker === 'connecting'}>{broker.label}</Pill>
          </>
        }
      />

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
                <h2 className="font-mono text-2xl font-semibold tracking-tight text-white">{d?.deviceId ?? 'Waiting for device…'}</h2>
                {d?.sensorType && <span className="chip bg-accent-500/10 text-accent-300 ring-accent-400/30">{d.sensorType}</span>}
                <Pill tone={statusTone(d?.status)} pulse={statusTone(d?.status) === 'good'}>{d?.status ?? 'No status yet'}</Pill>
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-400">
                <MapPin className="h-3.5 w-3.5" />
                {loc?.city ? [loc.city, loc.country].filter(Boolean).join(', ') : 'Location not reported yet'}
                <span className="mx-1 text-slate-600">·</span>
                <span className={clsx(d?.power.state === 'on' ? 'text-brand-300' : d?.power.state === 'off' ? 'text-amber-300' : 'text-slate-500')}>{mode}</span>
              </p>

              {!d && (
                <p className="mt-3 max-w-lg text-sm text-slate-400">
                  Listening for MQTT messages. The first telemetry or status payload populates this view automatically.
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

            <div className="flex justify-center sm:block">
              <PowerControl
                sw={d?.power ?? { state: 'unknown', pending: false }}
                disabled={controlsDisabled}
                onToggle={() => d && deviceFeed.sendCommand({ device_id: d.deviceId, command: 'power', state: d.power.state === 'on' ? 'STANDBY' : 'ACTIVE' })}
              />
            </div>
          </div>
        </div>

        <div className="card flex flex-col">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><MapPin className="h-4 w-4 text-brand-300" /> Location & network</h2>
            {loc?.country && <span className="text-xs text-slate-500">{loc.country}</span>}
          </div>
          <div className="flex flex-1 items-center gap-5 p-5">
            <div className="h-32 w-32 shrink-0">
              <CountryGlobe country={loc?.country} size={160} />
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
      </section>

      {/* ---------------- Climate ---------------- */}
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[
          { key: 'temperature' as const, title: 'Temperature', icon: Thermometer, iconTone: 'text-orange-300', unit: '°C', value: t?.temperature, min: 0, max: 50, ticks: [0, 10, 20, 30, 40, 50], stops: ['#3b82f6', '#2dd4bf', '#e9c46a', '#f43f5e'], s: tempStats, spark: '#e9c46a' },
          { key: 'humidity' as const, title: 'Humidity', icon: Droplets, iconTone: 'text-sky-300', unit: '% RH', value: t?.humidity, min: 0, max: 100, ticks: [0, 25, 50, 75, 100], stops: ['#e9c46a', '#2dd4bf', '#3b82f6'], s: humStats, spark: '#3b82f6' },
        ].map((g) => (
          <div key={g.key} className="card">
            <div className="card-header">
              <h2 className="card-title flex items-center gap-2"><g.icon className={clsx('h-4 w-4', g.iconTone)} /> {g.title}</h2>
              <Pill tone={tele.tone} pulse={tele.tone === 'good'}>{tele.label}</Pill>
            </div>
            <div className="px-5 pt-3">
              <div className="mx-auto h-44 max-w-[260px]">
                <ArcGauge value={g.value} min={g.min} max={g.max} unit={g.unit} ticks={g.ticks} stops={g.stops} />
              </div>
              <Sparkline samples={d?.history ?? []} field={g.key} color={g.spark} />
              <dl className="grid grid-cols-3 border-t border-white/[0.06] py-3 text-center text-xs">
                {(['min', 'avg', 'max'] as const).map((k) => (
                  <div key={k}>
                    <dt className="uppercase tracking-wider text-slate-500">{k}</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-slate-200">{g.s ? g.s[k].toFixed(1) : '—'}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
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
                {feed.commandsEnabled ? 'Toggle to publish a command to the device' : 'Read-only until the MQTT command topic is connected'}
              </p>
            </div>
          </div>
          <div className="grid flex-1 auto-rows-fr gap-3 p-5 sm:grid-cols-2">
            {LEDS.map((led) => {
              const sw = d?.leds[led.id] ?? { state: 'unknown' as const, pending: false };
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
                      {sw.error ?? (sw.pending ? 'Sending…' : sw.state === 'on' ? 'On' : sw.state === 'off' ? 'Off' : 'State unknown')}
                    </p>
                  </div>
                  <Toggle
                    sw={sw}
                    label={`${led.label} ${sw.state === 'on' ? 'on' : 'off'}`}
                    disabled={controlsDisabled}
                    onChange={(on) => d && deviceFeed.sendCommand({ device_id: d.deviceId, command: 'led', led: led.id, state: on ? 'ON' : 'OFF' })}
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2"><Activity className="h-4 w-4 text-brand-300" /> Link health</h2>
          </div>
          <ul className="divide-y divide-white/[0.05]">
            {[
              { icon: Cpu, label: 'Device status', v: d?.status ?? 'No status yet', tone: statusTone(d?.status) },
              { icon: Power, label: 'ESP32 mode', v: mode.replace(' mode', ''), tone: (d?.power.state === 'on' ? 'good' : d?.power.state === 'off' ? 'warn' : 'muted') as Tone },
              { icon: Wifi, label: 'Wi-Fi', v: t?.wifi_connected === undefined ? 'Unknown' : t.wifi_connected ? 'Connected' : 'Disconnected', tone: (t?.wifi_connected === undefined ? 'muted' : t.wifi_connected ? 'good' : 'bad') as Tone },
              { icon: Server, label: 'MQTT broker', v: ((x) => x.charAt(0).toUpperCase() + x.slice(1))(broker.label.replace('MQTT ', '')), tone: broker.tone },
              { icon: Radio, label: 'Telemetry', v: tele.tone === 'good' ? 'Running' : tele.label, tone: tele.tone },
              { icon: Network, label: 'Signal', v: signal ? `${signal.label} · ${t!.rssi} dBm` : 'Unknown', tone: (signal ? (signal.bars >= 3 ? 'good' : signal.bars === 2 ? 'warn' : 'bad') : 'muted') as Tone },
              { icon: feed.commandsEnabled ? Terminal : CircleSlash, label: 'Remote commands', v: feed.commandsEnabled ? 'Enabled' : 'Not configured', tone: (feed.commandsEnabled ? 'good' : 'muted') as Tone },
            ].map((row) => (
              <li key={row.label} className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="flex items-center gap-2.5 text-sm text-slate-300"><row.icon className="h-4 w-4 text-slate-500" /> {row.label}</span>
                <Pill tone={row.tone}>{row.v}</Pill>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------------- Message stream ---------------- */}
      <MessageStream entries={feed.log} now={now} />
    </div>
  );
}

function MessageStream({ entries, now }: { entries: LogEntry[]; now: number }) {
  const KIND: Record<LogEntry['kind'], Tone> = { telemetry: 'info', status: 'good', command: 'warn', rejected: 'bad' };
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
