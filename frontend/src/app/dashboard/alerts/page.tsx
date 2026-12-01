'use client';

import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useMemo, useState } from 'react';
import AlertList from '@/components/dashboard/AlertList';
import StatTile from '@/components/dashboard/StatTile';
import { ErrorBanner, PageHeader, Segmented } from '@/components/ui/primitives';
import { usePoll } from '@/lib/api';
import type { Alert, Severity } from '@/lib/types';

type View = 'active' | 'all';

export default function AlertsPage() {
  const [view, setView] = useState<View>('active');
  const [severity, setSeverity] = useState<'any' | Severity>('any');
  const { data, error, refresh } = usePoll<Alert[]>(`alerts?status=${view}&limit=200`, 5000);
  const active = usePoll<Alert[]>('alerts?status=active&limit=500', 5000);

  const filtered = useMemo(() => data?.filter((a) => severity === 'any' || a.severity === severity), [data, severity]);
  const c = useMemo(() => {
    const out = { critical: 0, warning: 0, info: 0 };
    active.data?.forEach((a) => out[a.severity]++);
    return out;
  }, [active.data]);

  return (
    <div className="space-y-6">
      <PageHeader title="Alerts" subtitle="Threshold breaches and device events across the fleet." />
      <ErrorBanner error={error} onRetry={refresh} />

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Open alerts" icon={AlertTriangle} iconTone="text-amber-300 bg-amber-500/10" value={active.data?.length ?? 0} loading={!active.data} hint="Awaiting acknowledgement" />
        <StatTile label="Critical" icon={AlertOctagon} iconTone="text-rose-300 bg-rose-500/10" value={c.critical} loading={!active.data} hint="Immediate action required" />
        <StatTile label="Warning" icon={AlertTriangle} iconTone="text-amber-300 bg-amber-500/10" value={c.warning} loading={!active.data} hint="Investigate soon" />
        <StatTile label="Informational" icon={Info} iconTone="text-brand-300 bg-brand-500/10" value={c.info} loading={!active.data} hint="No action needed" />
      </section>

      <div className="card">
        <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-5 py-4">
          <Segmented label="View" value={view} onChange={setView} options={[{ value: 'active', label: 'Open' }, { value: 'all', label: 'History' }]} />
          <Segmented
            label="Severity"
            value={severity}
            onChange={setSeverity}
            options={[{ value: 'any', label: 'All severities' }, { value: 'critical', label: 'Critical' }, { value: 'warning', label: 'Warning' }, { value: 'info', label: 'Info' }]}
          />
          <span className="ml-auto flex items-center gap-1.5 text-xs text-slate-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Acknowledging records your username and time
          </span>
        </div>
        <AlertList alerts={filtered} onChange={() => { void refresh(); void active.refresh(); }} />
      </div>
    </div>
  );
}
