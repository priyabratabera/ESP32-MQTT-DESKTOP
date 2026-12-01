'use client';

import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, WifiOff } from 'lucide-react';
import { useId } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, STATUS } from '@/lib/palette';
import type { Range, SeriesPoint } from '@/lib/types';
import { Skeleton } from '@/components/ui/primitives';

function tickFormatter(range: Range) {
  return (iso: string) => {
    const d = new Date(iso);
    if (range === '7d') return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  };
}

interface MetricChartProps {
  data: SeriesPoint[] | undefined;
  metric: keyof Pick<SeriesPoint, 'temperature' | 'humidity' | 'co2' | 'pressure' | 'power'>;
  label: string;
  unit: string;
  color: string;
  range: Range;
  height?: number;
  digits?: number;
}

/** Single-series area chart. One measure per chart — never dual-axis. */
export function MetricChart({ data, metric, label, unit, color, range, height = 240, digits = 1 }: MetricChartProps) {
  const gid = useId().replace(/:/g, '');
  if (!data) return <Skeleton className="w-full" style={{ height }} />;
  const points = data.filter((d) => d[metric] !== null);
  if (!points.length)
    return (
      <div className="flex items-center justify-center text-xs text-slate-500" style={{ height }}>
        No {label.toLowerCase()} data in this range
      </div>
    );

  return (
    <div style={{ height }} role="img" aria-label={`${label} over the last ${range}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <defs>
            <linearGradient id={`fill-${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={AXIS.grid} vertical={false} />
          <XAxis
            dataKey="bucket"
            tickFormatter={tickFormatter(range)}
            tick={{ fill: AXIS.tick, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            minTickGap={36}
          />
          <YAxis
            tick={{ fill: AXIS.tick, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={48}
            domain={['auto', 'auto']}
            tickFormatter={(v: number) => v.toLocaleString(undefined, { maximumFractionDigits: digits })}
          />
          <Tooltip
            cursor={{ stroke: 'rgba(226,232,240,0.35)', strokeWidth: 1, strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as SeriesPoint;
              return (
                <div className="rounded-lg border border-white/10 bg-ink-900/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
                  <p className="text-slate-400">
                    {new Date(p.bucket).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-slate-100">
                    <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                    {label}
                    <span className="ml-3 font-mono font-semibold tabular-nums">
                      {(p[metric] as number).toLocaleString(undefined, { maximumFractionDigits: digits })} {unit}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{p.samples.toLocaleString()} samples</p>
                </div>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey={metric}
            stroke={color}
            strokeWidth={2}
            fill={`url(#fill-${gid})`}
            dot={false}
            activeDot={{ r: 4.5, fill: color, stroke: '#0a1120', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Segmented fleet-status bar. Status colors always ship with icon + label. */
export function FleetStatusBar({ online, warning, offline }: { online: number; warning: number; offline: number }) {
  const total = Math.max(1, online + warning + offline);
  const parts = [
    { key: 'Online', value: online, color: STATUS.good, Icon: CheckCircle2 },
    { key: 'Warning', value: warning, color: STATUS.warning, Icon: AlertTriangle },
    { key: 'Offline', value: offline, color: STATUS.neutral, Icon: WifiOff },
  ];
  return (
    <div>
      <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`Online ${online}, warning ${warning}, offline ${offline}`}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.key} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={`${p.key}: ${p.value}`} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-3 gap-2">
        {parts.map(({ key, value, color, Icon }) => (
          <li key={key} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Icon className="h-3 w-3" style={{ color }} /> {key}
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-100">{value}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MeterRow({ label, value, max, suffix, className }: { label: string; value: number; max: number; suffix?: string; className?: string }) {
  const pct = Math.min(100, (value / Math.max(1, max)) * 100);
  return (
    <div className={clsx('space-y-1.5', className)}>
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono tabular-nums text-slate-400">
          {value}/{max} {suffix}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full bg-brand-400" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
