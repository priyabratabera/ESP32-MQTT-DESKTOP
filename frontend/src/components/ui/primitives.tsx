import clsx from 'clsx';
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, WifiOff } from 'lucide-react';
import type { DeviceStatus, Severity } from '@/lib/types';
import { signalBars } from '@/lib/format';

export function StatusBadge({ status }: { status: DeviceStatus }) {
  const cfg = {
    online: { label: 'Online', cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25', Icon: CheckCircle2 },
    warning: { label: 'Warning', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/25', Icon: AlertTriangle },
    offline: { label: 'Offline', cls: 'bg-slate-500/10 text-slate-300 ring-slate-500/25', Icon: WifiOff },
  }[status];
  return (
    <span className={clsx('chip', cfg.cls)}>
      <cfg.Icon className="h-3 w-3" /> {cfg.label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const cfg = {
    critical: { label: 'Critical', cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/30', Icon: AlertOctagon },
    warning: { label: 'Warning', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/30', Icon: AlertTriangle },
    info: { label: 'Info', cls: 'bg-brand-500/10 text-brand-300 ring-brand-500/30', Icon: Info },
  }[severity];
  return (
    <span className={clsx('chip', cfg.cls)}>
      <cfg.Icon className="h-3 w-3" /> {cfg.label}
    </span>
  );
}

export function SignalBars({ rssi, showValue = true }: { rssi: number | null; showValue?: boolean }) {
  const bars = signalBars(rssi);
  const tone = bars >= 3 ? 'bg-emerald-400' : bars === 2 ? 'bg-amber-400' : 'bg-rose-400';
  return (
    <span className="inline-flex items-center gap-2" title={rssi !== null ? `${rssi} dBm` : 'No signal data'}>
      <span className="flex h-3.5 items-end gap-[2px]" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={clsx('w-[3px] rounded-sm', i <= bars ? tone : 'bg-white/10')} style={{ height: `${i * 25}%` }} />
        ))}
      </span>
      {showValue && <span className="font-mono text-xs tabular-nums text-slate-400">{rssi ?? '—'} dBm</span>}
    </span>
  );
}

export function Battery({ level }: { level: number | null | undefined }) {
  if (level === null || level === undefined) return <span className="text-xs text-slate-500">Mains</span>;
  const tone = level > 50 ? 'bg-emerald-400' : level > 20 ? 'bg-amber-400' : 'bg-rose-400';
  return (
    <span className="inline-flex items-center gap-2" title={`Battery ${level}%`}>
      <span className="relative flex h-3 w-6 items-center rounded-[3px] border border-white/25 p-[1.5px]">
        <span className={clsx('h-full rounded-[1.5px]', tone)} style={{ width: `${Math.max(6, level)}%` }} />
        <span className="absolute -right-[3px] h-1.5 w-[2px] rounded-r bg-white/25" />
      </span>
      <span className="font-mono text-xs tabular-nums text-slate-400">{Math.round(level)}%</span>
    </span>
  );
}

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div className={clsx('relative overflow-hidden rounded-md bg-white/[0.04]', className)} style={style}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/[0.05] to-transparent" />
    </div>
  );
}

export function EmptyState({ title, text, icon: Icon = Info }: { title: string; text?: string; icon?: React.ElementType }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="rounded-full border border-white/10 bg-white/[0.03] p-3">
        <Icon className="h-5 w-5 text-slate-400" />
      </div>
      <p className="mt-3 text-sm font-medium text-slate-200">{title}</p>
      {text && <p className="mt-1 max-w-xs text-xs text-slate-500">{text}</p>}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error?: Error; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
      <span className="flex items-center gap-2">
        <AlertOctagon className="h-4 w-4" /> {error.message}
      </span>
      {onRetry && (
        <button className="btn-ghost py-1 text-xs" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly T[] | Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const v = (typeof o === 'string' ? o : o.value) as T;
        const l = typeof o === 'string' ? o : o.label;
        return (
          <button key={v} role="radio" aria-checked={v === value} data-active={v === value} onClick={() => onChange(v)}>
            {l}
          </button>
        );
      })}
    </div>
  );
}
