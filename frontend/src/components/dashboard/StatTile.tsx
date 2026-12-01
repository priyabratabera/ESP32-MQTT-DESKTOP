import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Skeleton } from '@/components/ui/primitives';

interface Props {
  label: string;
  value: React.ReactNode;
  unit?: string;
  icon: React.ElementType;
  iconTone?: string;
  hint?: React.ReactNode;
  delta?: { value: number | null; unit?: string; goodWhen?: 'up' | 'down' | 'neutral' };
  loading?: boolean;
}

export default function StatTile({ label, value, unit, icon: Icon, iconTone = 'text-brand-300 bg-brand-500/10', hint, delta, loading }: Props) {
  let deltaEl: React.ReactNode = null;
  if (delta && delta.value !== null && !Number.isNaN(delta.value)) {
    const v = Math.round(delta.value * 10) / 10;
    const dir = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    const good = delta.goodWhen === 'neutral' || dir === 'flat' ? null : dir === delta.goodWhen;
    const Arrow = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
    deltaEl = (
      <span className={clsx('inline-flex items-center gap-0.5 text-xs font-medium', good === null ? 'text-slate-400' : good ? 'text-emerald-400' : 'text-rose-400')}>
        <Arrow className="h-3.5 w-3.5" />
        {v > 0 ? '+' : ''}
        {v.toLocaleString()}
        {delta.unit}
        <span className="ml-1 font-normal text-slate-500">vs 1h ago</span>
      </span>
    );
  }
  return (
    <div className="card group p-4 transition hover:border-white/10">
      <div className="flex items-start justify-between">
        <p className="text-xs font-medium text-slate-400">{label}</p>
        <span className={clsx('rounded-lg p-1.5', iconTone)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-24" />
      ) : (
        <p className="mt-2 flex items-baseline gap-1">
          <span className="text-[26px] font-semibold tabular-nums tracking-tight text-white">{value}</span>
          {unit && <span className="text-sm text-slate-400">{unit}</span>}
        </p>
      )}
      <div className="mt-1.5 min-h-[18px] text-xs text-slate-500">{deltaEl ?? hint}</div>
    </div>
  );
}
