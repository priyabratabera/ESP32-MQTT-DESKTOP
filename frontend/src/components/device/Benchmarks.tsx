'use client';

import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, Droplets, Loader2, RefreshCw, Target, Thermometer, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { LEDS, SENSOR_LEDS, type Benchmarks, type DeviceState } from '@/lib/device-feed';

type Metric = 'temperature' | 'humidity';

const METRICS: { key: Metric; label: string; unit: string; min: number; max: number; icon: typeof Thermometer }[] = [
  { key: 'temperature', label: 'Temperature', unit: '°C', min: -40, max: 80, icon: Thermometer },
  { key: 'humidity', label: 'Humidity', unit: '%', min: 0, max: 100, icon: Droplets },
];

const ledOf = (id: string) => LEDS.find((l) => l.id === id)!;
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const same = (a: number | null | undefined, b: number | null | undefined) => (a ?? null) === (b ?? null) || (a != null && b != null && Math.abs(a - b) < 0.05);

interface SaveResult {
  saved: Benchmarks;
  sentToDevice: boolean;
  error?: string;
}

/**
 * Benchmarks for the SENSOR LED mode: saved on the server (PUT /devices/:id/benchmarks) and sent to the
 * device, which keeps them in flash. Above the temperature benchmark the red LED blinks, below it green;
 * above the humidity benchmark blue, below it white.
 */
export default function BenchmarksCard({
  hardwareId, saved, device, className,
}: {
  hardwareId?: string;
  /** As stored on the server (device record). */
  saved: Benchmarks;
  device?: DeviceState;
  className?: string;
}) {
  const qc = useQueryClient();
  // null = not editing: the boxes show the saved values (and follow them when they change)
  const [edit, setEdit] = useState<Record<Metric, string> | null>(null);
  const dirty = edit !== null;
  const draft: Record<Metric, string> = edit ?? { temperature: fmt(saved.temperature), humidity: fmt(saved.humidity) };
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null);

  // follow the saved values until the user starts editing
  const parsed = useMemo(() => {
    const out: Record<Metric, number | null> = { temperature: null, humidity: null };
    const errors: Partial<Record<Metric, string>> = {};
    for (const m of METRICS) {
      const raw = draft[m.key].trim();
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isFinite(n)) errors[m.key] = 'Enter a number';
      else if (n < m.min || n > m.max) errors[m.key] = `Between ${m.min} and ${m.max} ${m.unit}`;
      else out[m.key] = Math.round(n * 10) / 10;
    }
    return { values: out, errors };
  }, [draft]);

  const changed = !same(parsed.values.temperature, saved.temperature) || !same(parsed.values.humidity, saved.humidity);
  const invalid = Object.keys(parsed.errors).length > 0;

  const save = async () => {
    if (!hardwareId || invalid) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await api<SaveResult>(`devices/${encodeURIComponent(hardwareId)}/benchmarks`, {
        method: 'PUT',
        body: JSON.stringify(parsed.values),
      });
      await qc.invalidateQueries({ queryKey: ['devices'] });
      setEdit(null);
      setResult(
        r.sentToDevice
          ? { tone: 'good', text: 'Saved and sent to the device' }
          : { tone: 'warn', text: `Saved. Not sent yet (${r.error ?? 'device unreachable'}); it is sent automatically when the device is back.` },
      );
    } catch (e) {
      setResult({ tone: 'bad', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const reported = device?.benchmarks;
  const sensorOn = device?.ledMode === 'SENSOR';

  return (
    <div className={clsx('card', className)}>
      <div className="card-header">
        <div>
          <h2 className="card-title flex items-center gap-2"><Target className="h-4 w-4 text-brand-300" /> Sensor benchmarks</h2>
          <p className="card-subtitle">
            Used by <span className="text-slate-300">Sensor mode</span> in Connected components: above a benchmark one LED blinks, below it another.
            {!sensorOn && ' Sensor mode is off right now.'}
          </p>
        </div>
      </div>

      <div className="grid gap-4 p-5 md:grid-cols-2">
        {METRICS.map((m) => {
          const live = device?.telemetry?.[m.key];
          const bench = parsed.values[m.key];
          const leds = SENSOR_LEDS[m.key];
          const cmp = live == null || bench == null ? null : live > bench ? 'above' : live < bench ? 'below' : 'equal';
          const led = cmp === 'above' ? ledOf(leds.above) : cmp === 'below' ? ledOf(leds.below) : null;
          const onDevice = reported?.[m.key];
          const synced = reported !== undefined && same(onDevice, saved[m.key]);
          const error = parsed.errors[m.key];
          return (
            <div key={m.key} className="rounded-xl border border-white/[0.06] bg-white/[0.015] p-4">
              <label htmlFor={`bench-${m.key}`} className="flex items-center gap-2 text-sm font-medium text-slate-100">
                <m.icon className="h-4 w-4 text-slate-400" /> {m.label} benchmark
              </label>
              <div className="mt-3 flex items-center gap-2">
                <input
                  id={`bench-${m.key}`}
                  className={clsx('input font-mono', error && 'border-rose-400/60')}
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min={m.min}
                  max={m.max}
                  placeholder="Not set"
                  value={draft[m.key]}
                  onChange={(e) => {
                    setEdit({ ...draft, [m.key]: e.target.value });
                    setResult(null);
                  }}
                  aria-invalid={!!error}
                  aria-describedby={`bench-${m.key}-hint`}
                />
                <span className="w-6 text-sm text-slate-400">{m.unit}</span>
              </div>
              <p id={`bench-${m.key}-hint`} className={clsx('mt-1.5 text-xs', error ? 'text-rose-300' : 'text-slate-500')}>
                {error ?? (
                  <>
                    Above → <LedDot id={leds.above} /> blinks · below → <LedDot id={leds.below} /> blinks
                  </>
                )}
              </p>

              <dl className="mt-3 space-y-1.5 text-xs">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Now</dt>
                  <dd className="text-right text-slate-200">
                    {live == null ? '—' : `${live.toFixed(1)} ${m.unit}`}
                    {cmp && bench != null && (
                      <span className="text-slate-400">
                        {' '}· {cmp === 'equal' ? 'at the benchmark, no LED' : <>{cmp} → <LedDot id={led!.id} /></>}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">On the device</dt>
                  <dd className="flex items-center gap-1 text-right text-slate-200">
                    {reported === undefined ? (
                      <span className="text-slate-500">waiting for the device…</span>
                    ) : (
                      <>
                        {onDevice == null ? 'not set' : `${onDevice} ${m.unit}`}
                        {synced ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-label="matches the saved value" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5 text-amber-300" aria-label="not the saved value yet" />
                        )}
                      </>
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.05] px-5 py-4">
        <button type="button" className="btn-primary" disabled={!hardwareId || !changed || invalid || busy} onClick={save}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save benchmarks
        </button>
        {dirty && (
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={() => {
              setEdit(null);
              setResult(null);
            }}
          >
            Undo changes
          </button>
        )}
        {result && (
          <span
            role="status"
            className={clsx(
              'flex items-center gap-1.5 text-xs',
              result.tone === 'good' && 'text-emerald-300',
              result.tone === 'warn' && 'text-amber-300',
              result.tone === 'bad' && 'text-rose-300',
            )}
          >
            {result.tone === 'good' ? <CheckCircle2 className="h-3.5 w-3.5" /> : result.tone === 'bad' ? <XCircle className="h-3.5 w-3.5" /> : null}
            {result.text}
          </span>
        )}
        <span className="ml-auto text-xs text-slate-500">Leave a box empty to clear that benchmark.</span>
      </div>
    </div>
  );
}

function LedDot({ id }: { id: string }) {
  const led = ledOf(id);
  return (
    <span className="inline-flex items-center gap-1 text-slate-300">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: led.color }} aria-hidden />
      {led.label.replace(' LED', '')}
    </span>
  );
}
