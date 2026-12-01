'use client';

import { Check, Loader2, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import type { Alert } from '@/lib/types';
import { EmptyState, SeverityBadge, Skeleton } from '@/components/ui/primitives';

export default function AlertList({ alerts, onChange, compact = false }: { alerts?: Alert[]; onChange?: () => void; compact?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function ack(id: string) {
    setBusy(id);
    try {
      await api(`alerts/${id}/acknowledge`, { method: 'PATCH' });
      onChange?.();
    } finally {
      setBusy(null);
    }
  }

  if (!alerts)
    return (
      <div className="space-y-3 p-5">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    );
  if (!alerts.length) return <EmptyState icon={ShieldCheck} title="No active alerts" text="All devices are operating within configured thresholds." />;

  return (
    <ul className="divide-y divide-white/[0.05]">
      {alerts.map((a) => (
        <li key={a.id} className="flex items-start gap-3 px-5 py-3.5 transition hover:bg-white/[0.02]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={a.severity} />
              <span className="text-[11px] text-slate-500">{timeAgo(a.createdAt)}</span>
              {!compact && a.device && <span className="font-mono text-[11px] text-slate-500">{a.device.hardwareId}</span>}
            </div>
            <p className="mt-1.5 text-sm text-slate-200">{a.message}</p>
            {!compact && a.value !== null && (
              <p className="mt-0.5 text-xs text-slate-500">
                Reading {a.value} · threshold {a.threshold} · {a.device?.zone}
              </p>
            )}
            {a.acknowledged && (
              <p className="mt-1 text-[11px] text-emerald-400/80">
                Acknowledged by {a.acknowledgedBy} · {timeAgo(a.acknowledgedAt)}
              </p>
            )}
          </div>
          {!a.acknowledged && (
            <button className="btn-ghost shrink-0 px-2.5 py-1.5 text-xs" onClick={() => ack(a.id)} disabled={busy === a.id} aria-label={`Acknowledge alert: ${a.message}`}>
              {busy === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Ack
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
