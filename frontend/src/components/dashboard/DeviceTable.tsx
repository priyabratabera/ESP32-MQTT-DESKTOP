'use client';

import { ChevronRight, Cpu } from 'lucide-react';
import { fmt, fmtInt, timeAgo, TYPE_LABEL } from '@/lib/format';
import type { Device } from '@/lib/types';
import { Battery, EmptyState, SignalBars, Skeleton, StatusBadge } from '@/components/ui/primitives';

export function primaryReading(d: Device) {
  const l = d.latest;
  if (!l) return '—';
  if (d.type === 'power' && l.powerW !== null) return `${fmt(l.powerW / 1000, 2)} kW`;
  if (d.type === 'air_quality' && l.co2 !== null) return `${fmtInt(l.co2)} ppm`;
  return `${fmt(l.temperature)} °C`;
}

export default function DeviceTable({ devices, onSelect, dense = false }: { devices?: Device[]; onSelect?: (d: Device) => void; dense?: boolean }) {
  if (!devices)
    return (
      <div className="space-y-2 p-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  if (!devices.length) return <EmptyState icon={Cpu} title="No devices match" text="Try adjusting the search or filters." />;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b border-white/[0.06] text-left text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <th className="px-5 py-3 font-medium">Device</th>
            {!dense && <th className="px-3 py-3 font-medium">Type</th>}
            <th className="px-3 py-3 font-medium">Status</th>
            <th className="px-3 py-3 text-right font-medium">Reading</th>
            {!dense && <th className="px-3 py-3 text-right font-medium">Humidity</th>}
            <th className="px-3 py-3 font-medium">Signal</th>
            <th className="px-3 py-3 font-medium">Battery</th>
            <th className="px-3 py-3 font-medium">Last seen</th>
            {onSelect && <th className="w-8" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.04]">
          {devices.map((d) => (
            <tr
              key={d.id}
              className={onSelect ? 'cursor-pointer transition hover:bg-white/[0.025]' : undefined}
              onClick={() => onSelect?.(d)}
              tabIndex={onSelect ? 0 : undefined}
              onKeyDown={(e) => e.key === 'Enter' && onSelect?.(d)}
            >
              <td className="px-5 py-3">
                <div className="font-medium text-slate-100">{d.name}</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                  {d.hardwareId} · {d.zone}
                </div>
              </td>
              {!dense && <td className="px-3 py-3 text-xs text-slate-400">{TYPE_LABEL[d.type]}</td>}
              <td className="px-3 py-3">
                <StatusBadge status={d.status} />
              </td>
              <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-100">{primaryReading(d)}</td>
              {!dense && <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-400">{d.latest ? `${fmt(d.latest.humidity)} %` : '—'}</td>}
              <td className="px-3 py-3">
                <SignalBars rssi={d.rssi} />
              </td>
              <td className="px-3 py-3">
                <Battery level={d.batteryLevel} />
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-400">{timeAgo(d.lastSeenAt)}</td>
              {onSelect && (
                <td className="pr-4">
                  <ChevronRight className="h-4 w-4 text-slate-600" />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
