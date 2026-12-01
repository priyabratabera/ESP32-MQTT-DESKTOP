'use client';

import { Radio } from 'lucide-react';
import { useState } from 'react';
import { MetricChart } from '@/components/dashboard/charts';
import { ErrorBanner, PageHeader, Segmented } from '@/components/ui/primitives';
import { usePoll } from '@/lib/api';
import { fmt, fmtInt, timeAgo } from '@/lib/format';
import { SERIES } from '@/lib/palette';
import type { Device, Range, Reading, SeriesPoint } from '@/lib/types';

const CHARTS = [
  { metric: 'temperature' as const, label: 'Temperature', unit: '°C', color: SERIES.orange, digits: 1 },
  { metric: 'humidity' as const, label: 'Relative humidity', unit: '%', color: SERIES.blue, digits: 1 },
  { metric: 'co2' as const, label: 'CO₂ concentration', unit: 'ppm', color: SERIES.aqua, digits: 0 },
  { metric: 'pressure' as const, label: 'Barometric pressure', unit: 'hPa', color: SERIES.violet, digits: 1 },
];

export default function AnalyticsPage() {
  const [range, setRange] = useState<Range>('24h');
  const [deviceId, setDeviceId] = useState('');
  const devices = usePoll<Device[]>('devices', 0);
  const series = usePoll<SeriesPoint[]>(`telemetry/series?range=${range}${deviceId ? `&deviceId=${deviceId}` : ''}`, 15000);
  const feed = usePoll<Reading[]>('telemetry/latest?limit=30', 3000);

  const samples = series.data?.reduce((n, p) => n + p.samples, 0) ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        subtitle={`${fmtInt(samples)} samples aggregated over the last ${range}`}
        actions={
          <>
            <select className="input h-9 w-auto py-0 text-[13px]" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} aria-label="Device">
              <option value="">All devices</option>
              {devices.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <Segmented label="Time range" value={range} options={['1h', '6h', '24h', '7d'] as const} onChange={setRange} />
          </>
        }
      />
      <ErrorBanner error={series.error} onRetry={series.refresh} />

      <section className="grid gap-4 lg:grid-cols-2">
        {CHARTS.map((c) => (
          <div key={c.metric} className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{c.label}</h2>
                <p className="card-subtitle">Average per interval · {c.unit}</p>
              </div>
            </div>
            <div className="p-3 pt-4">
              <MetricChart data={series.data} {...c} range={range} height={220} />
            </div>
          </div>
        ))}
      </section>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title flex items-center gap-2">
              <Radio className="h-4 w-4 text-emerald-400" /> Live ingest stream
            </h2>
            <p className="card-subtitle">Latest 30 messages received from devices · refreshes every 3s</p>
          </div>
        </div>
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 bg-ink-900">
              <tr className="border-b border-white/[0.06] text-left text-[11px] uppercase tracking-wider text-slate-500">
                <th className="px-5 py-2.5 font-medium">Received</th>
                <th className="px-3 py-2.5 font-medium">Device</th>
                <th className="px-3 py-2.5 text-right font-medium">Temp °C</th>
                <th className="px-3 py-2.5 text-right font-medium">Humidity %</th>
                <th className="px-3 py-2.5 text-right font-medium">CO₂ ppm</th>
                <th className="px-3 py-2.5 text-right font-medium">Power W</th>
                <th className="px-5 py-2.5 text-right font-medium">RSSI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04] font-mono text-xs tabular-nums">
              {feed.data?.map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="whitespace-nowrap px-5 py-2 text-slate-400">
                    {new Date(r.recordedAt).toLocaleTimeString()} <span className="text-slate-600">· {timeAgo(r.recordedAt)}</span>
                  </td>
                  <td className="px-3 py-2 font-sans text-slate-200">
                    {r.deviceName} <span className="font-mono text-[11px] text-slate-500">{r.hardwareId}</span>
                  </td>
                  <td className="px-3 py-2 text-right text-slate-200">{fmt(r.temperature)}</td>
                  <td className="px-3 py-2 text-right text-slate-300">{fmt(r.humidity)}</td>
                  <td className="px-3 py-2 text-right text-slate-300">{r.co2 !== null ? fmtInt(r.co2) : '—'}</td>
                  <td className="px-3 py-2 text-right text-slate-300">{r.powerW !== null ? fmtInt(r.powerW) : '—'}</td>
                  <td className="px-5 py-2 text-right text-slate-400">{r.rssi ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
