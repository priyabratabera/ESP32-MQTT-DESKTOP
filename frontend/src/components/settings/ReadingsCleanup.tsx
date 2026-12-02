'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2, Eraser, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/lib/api';
import type { Device } from '@/lib/types';

const MAX = 10_000_000;

interface Storage { total: number; oldest: string | null; newest: string | null }
interface Preview { rows: number; from: string | null; to: string | null }
interface PurgeResult { deleted: number; from: string | null; to: string | null; remaining: number; oldestRemaining: string | null }

const schema = z.object({
  count: z.coerce
    .number({ invalid_type_error: 'Enter a number' })
    .int('Whole numbers only')
    .min(1, 'At least 1 record')
    .max(MAX, `At most ${MAX.toLocaleString()} records at a time`),
  deviceId: z.string(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const fmt = (d: string | null | undefined) => (d ? format(new Date(d), 'dd MMM yyyy, HH:mm:ss') : '—');

function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Settings card: permanently delete the N oldest rows from `sensor_readings`, for all devices or one.
 * Shows the exact time range that will be removed and asks for confirmation. Admin only (enforced by the API).
 */
export default function ReadingsCleanup({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<FormOut | null>(null);
  const [result, setResult] = useState<PurgeResult | null>(null);

  const { register, handleSubmit, control, formState: { errors } } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: { count: 1000, deviceId: '' },
    mode: 'onChange',
  });
  const watched = useWatch({ control });
  const deviceId = watched.deviceId ?? '';
  const parsed = schema.safeParse(watched);
  const count = useDebounced(parsed.success ? parsed.data.count : null);
  const scope = deviceId ? `?deviceId=${deviceId}` : '';

  const devices = useQuery({ queryKey: ['devices'], queryFn: () => api<Device[]>('devices') });
  const storage = useQuery({
    queryKey: ['readings-storage', deviceId],
    queryFn: () => api<Storage>(`telemetry/storage${scope}`),
    refetchInterval: 15_000,
  });
  const preview = useQuery({
    queryKey: ['purge-preview', count, deviceId],
    queryFn: () => api<Preview>(`telemetry/purge-preview?count=${count}${deviceId ? `&deviceId=${deviceId}` : ''}`),
    enabled: count !== null,
  });

  const purge = useMutation({
    mutationFn: (v: FormOut) =>
      api<PurgeResult>('telemetry/purge-oldest', { method: 'POST', body: JSON.stringify({ count: v.count, ...(v.deviceId ? { deviceId: v.deviceId } : {}) }) }),
    onSuccess: (r) => {
      setResult(r);
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ['readings-storage'] });
      void qc.invalidateQueries({ queryKey: ['purge-preview'] });
    },
  });

  const deviceLabel = (id: string) => {
    const d = devices.data?.find((x) => x.id === id);
    return d ? `${d.name} (${d.hardwareId})` : 'all devices';
  };
  const total = storage.data?.total ?? 0;
  // the preview must match what is typed before the delete can be confirmed
  const settled = parsed.success && count === parsed.data.count && !preview.isFetching;
  const willDelete = preview.data?.rows ?? 0;

  return (
    <section className="card lg:col-span-2">
      <div className="card-header">
        <h2 className="card-title flex items-center gap-2"><Eraser className="h-4 w-4 text-brand-300" /> Sensor data cleanup</h2>
        <span className="text-xs text-slate-500">Table · sensor_readings</span>
      </div>

      <div className="grid gap-6 p-5 md:grid-cols-[1fr_1.3fr]">
        {/* current storage */}
        <dl className="grid grid-cols-2 content-start gap-3 text-sm">
          <div className="col-span-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
            <dt className="text-xs text-slate-500">Stored readings{deviceId ? ` · ${deviceLabel(deviceId)}` : ''}</dt>
            <dd className="mt-1 font-mono text-2xl tabular-nums text-slate-100">{storage.data ? total.toLocaleString() : '—'}</dd>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
            <dt className="text-xs text-slate-500">Oldest</dt>
            <dd className="mt-1 font-mono text-xs text-slate-200">{fmt(storage.data?.oldest)}</dd>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3">
            <dt className="text-xs text-slate-500">Newest</dt>
            <dd className="mt-1 font-mono text-xs text-slate-200">{fmt(storage.data?.newest)}</dd>
          </div>
        </dl>

        {/* form */}
        <form className="space-y-4" onSubmit={handleSubmit((v) => { setResult(null); setConfirm(v); })} noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="purge-count" className="mb-1.5 block text-xs font-medium text-slate-300">Number of records to delete</label>
              <input
                id="purge-count"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX}
                step={1}
                className="input font-mono"
                aria-invalid={!!errors.count}
                aria-describedby="purge-count-help"
                {...register('count')}
              />
              {errors.count ? (
                <p className="mt-1 text-xs text-rose-300">{errors.count.message}</p>
              ) : (
                <p id="purge-count-help" className="mt-1 text-xs text-slate-500">Oldest records are deleted first.</p>
              )}
            </div>
            <div>
              <label htmlFor="purge-device" className="mb-1.5 block text-xs font-medium text-slate-300">Device</label>
              <select id="purge-device" className="input" {...register('deviceId')}>
                <option value="">All devices</option>
                {devices.data?.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.hardwareId})</option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-3.5 py-3 text-xs leading-relaxed text-amber-100/90" aria-live="polite">
            {preview.isFetching && !preview.data ? (
              <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3 w-3 animate-spin" /> Calculating…</span>
            ) : preview.data && willDelete > 0 ? (
              <>
                Will delete <b className="font-mono">{willDelete.toLocaleString()}</b> record{willDelete === 1 ? '' : 's'} from {deviceLabel(deviceId)}, recorded{' '}
                <b className="font-mono">{fmt(preview.data.from)}</b> → <b className="font-mono">{fmt(preview.data.to)}</b>.
                {parsed.success && parsed.data.count > willDelete && <> Only {willDelete.toLocaleString()} exist, so this deletes <b>everything</b> in scope.</>}
              </>
            ) : (
              'Nothing to delete.'
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn bg-rose-500 text-white hover:bg-rose-400" disabled={!isAdmin || !settled || willDelete === 0 || purge.isPending}>
              <Eraser className="h-4 w-4" /> Delete oldest records
            </button>
            {!isAdmin && <span className="text-xs text-slate-500">Only administrators can delete data.</span>}
          </div>

          {result && (
            <p className="flex items-start gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.06] px-3.5 py-3 text-xs text-emerald-100/90" role="status">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
              <span>
                Deleted <b className="font-mono">{result.deleted.toLocaleString()}</b> records ({fmt(result.from)} → {fmt(result.to)}).{' '}
                {result.remaining.toLocaleString()} remain{result.oldestRemaining ? `; oldest is now ${fmt(result.oldestRemaining)}` : ''}.
              </span>
            </p>
          )}
        </form>
      </div>

      {/* portal: the card's backdrop blur would otherwise trap the fixed overlay inside the card */}
      {confirm && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="purge-title" aria-describedby="purge-desc">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !purge.isPending && setConfirm(null)} />
          <div className="relative w-full max-w-md animate-fade-up rounded-xl border border-white/10 bg-ink-900 p-6 shadow-2xl">
            <h2 id="purge-title" className="flex items-center gap-2 text-base font-semibold text-white">
              <AlertTriangle className="h-5 w-5 text-rose-400" /> Delete {Math.min(confirm.count, willDelete).toLocaleString()} oldest records?
            </h2>
            <p id="purge-desc" className="mt-2 text-sm text-slate-400">
              Readings from <span className="text-slate-200">{deviceLabel(confirm.deviceId)}</span> recorded between{' '}
              <span className="font-mono text-slate-200">{fmt(preview.data?.from)}</span> and <span className="font-mono text-slate-200">{fmt(preview.data?.to)}</span>{' '}
              will be permanently removed from the database. This cannot be undone.
            </p>
            {purge.error && <p className="mt-3 text-xs text-rose-300">{(purge.error as Error).message}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setConfirm(null)} disabled={purge.isPending} autoFocus>Cancel</button>
              <button className="btn bg-rose-500 text-white hover:bg-rose-400" disabled={purge.isPending} onClick={() => purge.mutate(confirm)}>
                {purge.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Delete permanently
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}
