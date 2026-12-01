'use client';

import { Download, MapPin, Search, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { MetricChart } from '@/components/dashboard/charts';
import DeviceTable, { primaryReading } from '@/components/dashboard/DeviceTable';
import { Battery, ErrorBanner, PageHeader, Segmented, SignalBars, StatusBadge } from '@/components/ui/primitives';
import { usePoll } from '@/lib/api';
import { fmt, timeAgo, TYPE_LABEL } from '@/lib/format';
import { SERIES } from '@/lib/palette';
import type { Device, DeviceStatus, Range, SeriesPoint } from '@/lib/types';

type StatusFilter = 'all' | DeviceStatus;

const METRICS = {
  temperature: { label: 'Temperature', unit: '°C', color: SERIES.orange, digits: 1 },
  humidity: { label: 'Humidity', unit: '%', color: SERIES.blue, digits: 1 },
  co2: { label: 'CO₂', unit: 'ppm', color: SERIES.aqua, digits: 0 },
  power: { label: 'Power', unit: 'kW', color: SERIES.violet, digits: 2 },
} as const;
type MetricKey = keyof typeof METRICS;

function metricsFor(d: Device): MetricKey[] {
  if (d.type === 'air_quality') return ['co2', 'temperature', 'humidity'];
  if (d.type === 'power') return ['power', 'temperature'];
  return ['temperature', 'humidity'];
}

function exportCsv(devices: Device[]) {
  const header = ['hardware_id', 'name', 'type', 'zone', 'location', 'status', 'temperature', 'humidity', 'co2', 'power_w', 'rssi', 'battery', 'firmware', 'ip', 'last_seen'];
  const rows = devices.map((d) => [
    d.hardwareId, d.name, d.type, d.zone, d.location, d.status,
    d.latest?.temperature ?? '', d.latest?.humidity ?? '', d.latest?.co2 ?? '', d.latest?.powerW ?? '',
    d.rssi ?? '', d.batteryLevel ?? '', d.firmwareVersion, d.ipAddress ?? '', d.lastSeenAt ?? '',
  ]);
  const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `devices-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function DeviceDrawer({ device, onClose }: { device: Device; onClose: () => void }) {
  const [range, setRange] = useState<Range>('6h');
  const options = metricsFor(device);
  const [metric, setMetric] = useState<MetricKey>(options[0]);
  const series = usePoll<SeriesPoint[]>(`telemetry/series?range=${range}&deviceId=${device.id}`, 10000);
  const m = METRICS[metric];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const facts: Array<[string, React.ReactNode]> = [
    ['Hardware ID', <span key="h" className="font-mono">{device.hardwareId}</span>],
    ['Type', TYPE_LABEL[device.type]],
    ['Firmware', <span key="f" className="font-mono">v{device.firmwareVersion}</span>],
    ['IP address', <span key="i" className="font-mono">{device.ipAddress ?? '—'}</span>],
    ['MAC address', <span key="m" className="font-mono">{device.macAddress ?? '—'}</span>],
    ['Signal', <SignalBars key="s" rssi={device.rssi} />],
    ['Battery', <Battery key="b" level={device.batteryLevel} />],
    ['Last seen', timeAgo(device.lastSeenAt)],
  ];

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${device.name} details`}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-xl animate-fade-up flex-col border-l border-white/10 bg-ink-900 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-6 py-5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-white">{device.name}</h2>
              <StatusBadge status={device.status} />
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
              <MapPin className="h-3.5 w-3.5" /> {device.location}
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-200" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-3 gap-3">
            {[
              ['Current', primaryReading(device)],
              ['Humidity', device.latest ? `${fmt(device.latest.humidity)} %` : '—'],
              ['Pressure', device.latest ? `${fmt(device.latest.pressure, 0)} hPa` : '—'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-[11px] text-slate-500">{k}</p>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-100">{v}</p>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
              <Segmented label="Metric" value={metric} options={options.map((k) => ({ value: k, label: METRICS[k].label }))} onChange={setMetric} />
              <Segmented label="Range" value={range} options={['1h', '6h', '24h', '7d'] as const} onChange={setRange} />
            </div>
            <div className="p-3 pt-4">
              <MetricChart data={series.data} metric={metric} label={m.label} unit={m.unit} color={m.color} range={range} height={220} digits={m.digits} />
            </div>
          </div>

          <dl className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06]">
            {facts.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <dt className="text-slate-400">{k}</dt>
                <dd className="text-slate-200">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>
    </div>
  );
}

function DevicesView() {
  const params = useSearchParams();
  const { data, error, refresh } = usePoll<Device[]>('devices', 5000);
  const [q, setQ] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [zone, setZone] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => setQ(params.get('q') ?? ''), [params]);

  const zones = useMemo(() => Array.from(new Set(data?.map((d) => d.zone) ?? [])).sort(), [data]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data?.filter(
      (d) =>
        (status === 'all' || d.status === status) &&
        (zone === 'all' || d.zone === zone) &&
        (!needle || [d.name, d.hardwareId, d.location, d.zone].some((v) => v.toLowerCase().includes(needle))),
    );
  }, [data, q, status, zone]);

  const counts = useMemo(() => {
    const c = { all: data?.length ?? 0, online: 0, warning: 0, offline: 0 };
    data?.forEach((d) => c[d.status]++);
    return c;
  }, [data]);

  const selected = data?.find((d) => d.id === selectedId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Devices"
        subtitle="Inventory and live state of every registered ESP32 node."
        actions={
          <button className="btn-ghost py-1.5" onClick={() => filtered && exportCsv(filtered)} disabled={!filtered?.length}>
            <Download className="h-4 w-4" /> Export CSV
          </button>
        }
      />
      <ErrorBanner error={error} onRetry={refresh} />

      <div className="card">
        <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-5 py-4">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input className="input h-9 py-0 pl-9 text-[13px]" placeholder="Filter by name, ID, location…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter devices" />
          </div>
          <Segmented
            label="Status"
            value={status}
            onChange={setStatus}
            options={(['all', 'online', 'warning', 'offline'] as const).map((s) => ({ value: s, label: `${s[0].toUpperCase()}${s.slice(1)} · ${counts[s]}` }))}
          />
          <select className="input h-9 w-auto py-0 text-[13px]" value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Zone">
            <option value="all">All zones</option>
            {zones.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
          <span className="ml-auto text-xs text-slate-500">
            {filtered?.length ?? 0} of {data?.length ?? 0} devices
          </span>
        </div>
        <DeviceTable devices={filtered} onSelect={(d) => setSelectedId(d.id)} />
      </div>

      {selected && <DeviceDrawer key={selected.id} device={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

export default function DevicesPage() {
  return (
    <Suspense>
      <DevicesView />
    </Suspense>
  );
}
