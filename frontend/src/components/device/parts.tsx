'use client';

import clsx from 'clsx';
import { geoCentroid, geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo';
import type { Feature, Geometry } from 'geojson';
import { Check, Copy, Loader2, Power } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import countriesTopo from 'world-atlas/countries-110m.json';
import type { Sample, Switch } from '@/lib/device-feed';

/* ------------------------------------------------------------------ */
/*  Clock — re-render once a second for "x s ago" labels               */
/* ------------------------------------------------------------------ */

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function ago(ts: number | undefined, now: number) {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ${m % 60}m ago`;
}

/* ------------------------------------------------------------------ */
/*  ESP32 DevKit illustration                                          */
/* ------------------------------------------------------------------ */

export function Esp32Board({ live }: { live: boolean }) {
  return (
    <svg viewBox="0 0 120 160" className="h-full w-full" aria-hidden>
      <defs>
        <linearGradient id="pcb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f2937" />
          <stop offset="1" stopColor="#0b1220" />
        </linearGradient>
        <linearGradient id="can" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e5e7eb" />
          <stop offset="1" stopColor="#9ca3af" />
        </linearGradient>
      </defs>
      {/* header pins */}
      {Array.from({ length: 15 }).map((_, i) => (
        <g key={i}>
          <rect x="14" y={22 + i * 8.4} width="6" height="5" rx="1" fill="#d4a72c" opacity=".85" />
          <rect x="100" y={22 + i * 8.4} width="6" height="5" rx="1" fill="#d4a72c" opacity=".85" />
        </g>
      ))}
      <rect x="20" y="8" width="80" height="146" rx="6" fill="url(#pcb)" stroke="#334155" />
      {/* PCB antenna */}
      <path d="M32 14 h56 v6 h-50 v5 h50 v5 h-56" fill="none" stroke="#d4a72c" strokeWidth="1.6" opacity=".9" />
      {/* WROOM module */}
      <rect x="30" y="34" width="60" height="50" rx="3" fill="url(#can)" stroke="#6b7280" />
      <text x="60" y="56" textAnchor="middle" fontSize="8" fontWeight="700" fill="#374151" fontFamily="var(--font-mono)">ESP32</text>
      <text x="60" y="67" textAnchor="middle" fontSize="5" fill="#4b5563" fontFamily="var(--font-mono)">WROOM-32</text>
      {/* chips & parts */}
      <rect x="44" y="96" width="32" height="18" rx="2" fill="#111827" stroke="#374151" />
      <rect x="30" y="120" width="10" height="6" rx="1" fill="#111827" />
      <rect x="80" y="120" width="10" height="6" rx="1" fill="#111827" />
      <circle cx="35" cy="140" r="4" fill="#1f2937" stroke="#4b5563" />
      <circle cx="85" cy="140" r="4" fill="#1f2937" stroke="#4b5563" />
      {/* USB */}
      <rect x="50" y="144" width="20" height="12" rx="2" fill="#9ca3af" stroke="#6b7280" />
      {/* power + activity LEDs */}
      <circle cx="68" cy="128" r="2.4" fill={live ? '#f43f5e' : '#4b5563'} />
      <circle cx="52" cy="128" r="2.4" fill={live ? '#2dd4bf' : '#4b5563'} className={live ? 'anim-blink' : undefined} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Country locator globe (Natural Earth 110m)                          */
/* ------------------------------------------------------------------ */

type CountryFeature = Feature<Geometry, { name: string }>;
const countries = (() => {
  const topo = countriesTopo as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
  return (feature(topo, topo.objects.countries) as unknown as { features: CountryFeature[] }).features;
})();
const graticule = geoGraticule10();

/** One full turn every 90 s. */
const GLOBE_SPIN_DEG_PER_SEC = 4;
/** Duration of one top→bottom laser pass (it then returns bottom→top). */
const SCAN_SECONDS = 3;

export function CountryGlobe({ country, size = 180 }: { country?: string; size?: number }) {
  const match = useMemo(
    () => (country ? countries.find((c) => c.properties.name.toLowerCase() === country.trim().toLowerCase()) : undefined),
    [country],
  );
  const landRef = useRef<SVGPathElement>(null);
  const gridRef = useRef<SVGPathElement>(null);
  const hiRef = useRef<SVGPathElement>(null);
  const hiGlowRef = useRef<SVGPathElement>(null);
  const [reduced, setReduced] = useState(false);
  const r = size / 2 - 4;
  const c = size / 2;
  const uid = useId().replace(/:/g, '');

  useEffect(() => {
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReduced(isReduced);
    const projection = geoOrthographic().scale(r).translate([c, c]).clipAngle(90);
    const path = geoPath(projection);
    // Start with the reported country (or Africa/Europe) facing the viewer, then spin eastward.
    const [lon0, lat0] = match ? geoCentroid(match) : [20, 15];
    const tilt = -Math.max(-30, Math.min(30, lat0 * 0.6));
    const start = performance.now();
    let raf = 0;
    let last = 0;

    const draw = (now: number) => {
      if (now - last >= 33) {
        last = now;
        const lon = -lon0 + (isReduced ? 0 : ((now - start) / 1000) * GLOBE_SPIN_DEG_PER_SEC);
        projection.rotate([lon, tilt]);
        gridRef.current?.setAttribute('d', path(graticule) ?? '');
        landRef.current?.setAttribute('d', countries.map((f) => path(f) ?? '').join(' '));
        if (match) {
          const d = path(match) ?? '';
          hiRef.current?.setAttribute('d', d);
          hiGlowRef.current?.setAttribute('d', d);
        }
      }
      if (!isReduced) raf = requestAnimationFrame(draw);
    };
    draw(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [match, r, c]);

  const top = c - r;
  const bottom = c + r;

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full" role="img" aria-label={match ? `Rotating globe highlighting ${match.properties.name}` : 'Rotating globe'}>
      <defs>
        <radialGradient id={`${uid}-ocean`} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#12456b" />
          <stop offset="1" stopColor="#061a2e" />
        </radialGradient>
        <radialGradient id={`${uid}-atmo`} cx="50%" cy="50%" r="50%">
          <stop offset=".86" stopColor="#5eead4" stopOpacity="0" />
          <stop offset=".95" stopColor="#5eead4" stopOpacity=".25" />
          <stop offset="1" stopColor="#5eead4" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-shade`} cx="35%" cy="30%" r="80%">
          <stop offset=".55" stopColor="#020617" stopOpacity="0" />
          <stop offset="1" stopColor="#020617" stopOpacity=".55" />
        </radialGradient>
        {/* laser: symmetric glow band so it reads the same travelling down or up */}
        <linearGradient id={`${uid}-beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4ade80" stopOpacity="0" />
          <stop offset=".35" stopColor="#4ade80" stopOpacity=".22" />
          <stop offset=".5" stopColor="#86efac" stopOpacity=".7" />
          <stop offset=".65" stopColor="#4ade80" stopOpacity=".22" />
          <stop offset="1" stopColor="#4ade80" stopOpacity="0" />
        </linearGradient>
        <filter id={`${uid}-glow`} x="-20%" y="-300%" width="140%" height="700%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
        <clipPath id={`${uid}-clip`}>
          <circle cx={c} cy={c} r={r} />
        </clipPath>
      </defs>

      <circle cx={c} cy={c} r={size / 2} fill={`url(#${uid}-atmo)`} />
      <circle cx={c} cy={c} r={r} fill={`url(#${uid}-ocean)`} />
      <g clipPath={`url(#${uid}-clip)`}>
        <path ref={gridRef} fill="none" stroke="#5eead4" strokeOpacity=".1" strokeWidth=".5" />
        <path ref={landRef} fill="#1f5f52" stroke="#0b2a3f" strokeWidth=".4" />
        {match && (
          <>
            <path ref={hiGlowRef} fill="none" stroke="#2dd4bf" strokeWidth="4" strokeOpacity=".25" />
            <path ref={hiRef} fill="#2dd4bf" stroke="#ccfbf1" strokeWidth=".8" />
          </>
        )}
        <circle cx={c} cy={c} r={r} fill={`url(#${uid}-shade)`} />

        {/* green laser scan: top → bottom → top */}
        {!reduced && (
          <g>
            <animateTransform
              attributeName="transform"
              type="translate"
              values={`0 ${top}; 0 ${bottom}; 0 ${top}`}
              keyTimes="0; 0.5; 1"
              calcMode="linear"
              dur={`${SCAN_SECONDS * 2}s`}
              repeatCount="indefinite"
            />
            <rect x={c - r} y={-22} width={r * 2} height={44} fill={`url(#${uid}-beam)`} />
            <line x1={c - r} x2={c + r} y1={0} y2={0} stroke="#22c55e" strokeWidth="4" strokeOpacity=".9" filter={`url(#${uid}-glow)`} />
            <line x1={c - r} x2={c + r} y1={0} y2={0} stroke="#dcfce7" strokeWidth="1.2" />
          </g>
        )}
      </g>
      <circle cx={c} cy={c} r={r} fill="none" stroke="#5eead4" strokeOpacity=".35" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Arc gauge with session sparkline                                    */
/* ------------------------------------------------------------------ */

const ARC = 240;
function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}
function arcPath(cx: number, cy: number, r: number, from: number, to: number) {
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  return `M${x1} ${y1} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

export function ArcGauge({
  value, min, max, unit, digits = 1, stops, ticks,
}: { value?: number; min: number; max: number; unit: string; digits?: number; stops: string[]; ticks: number[] }) {
  const id = `g${stops.join('').replace(/#/g, '')}`;
  const start = -ARC / 2;
  const pct = value === undefined ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)));
  const end = start + ARC * pct;
  const [kx, ky] = polar(100, 100, 78, end);
  return (
    <svg viewBox="0 0 200 170" className="h-full w-full">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          {stops.map((c, i) => (
            <stop key={c} offset={i / (stops.length - 1)} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      <path d={arcPath(100, 100, 78, start, start + ARC)} fill="none" stroke="rgba(148,163,184,.12)" strokeWidth="12" strokeLinecap="round" />
      {value !== undefined && pct > 0.002 && (
        <path d={arcPath(100, 100, 78, start, end)} fill="none" stroke={`url(#${id})`} strokeWidth="12" strokeLinecap="round" style={{ transition: 'all .6s ease' }} />
      )}
      {ticks.map((t) => {
        const deg = start + (ARC * (t - min)) / (max - min);
        const [x1, y1] = polar(100, 100, 62, deg);
        const [tx, ty] = polar(100, 100, 50, deg);
        return (
          <g key={t}>
            <circle cx={x1} cy={y1} r="1.2" fill="#475569" />
            <text x={tx} y={ty + 3} textAnchor="middle" fontSize="8" fill="#64748b" fontFamily="var(--font-mono)">{t}</text>
          </g>
        );
      })}
      {value !== undefined && <circle cx={kx} cy={ky} r="7" fill="#0a1120" stroke="#e2e8f0" strokeWidth="2.5" />}
      <text x="100" y="108" textAnchor="middle" fontSize="30" fontWeight="600" fill="#f8fafc" fontFamily="var(--font-inter)">
        {value === undefined ? '—' : value.toFixed(digits)}
      </text>
      <text x="100" y="128" textAnchor="middle" fontSize="11" fill="#94a3b8">{unit}</text>
    </svg>
  );
}

export function Sparkline({ samples, field, color }: { samples: Sample[]; field: 'temperature' | 'humidity'; color: string }) {
  const pts = samples.filter((s) => typeof s[field] === 'number');
  if (pts.length < 2) {
    return <div className="flex h-10 items-center justify-center text-[11px] text-slate-500">Trend appears after 2+ readings</div>;
  }
  const vals = pts.map((p) => p[field] as number);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t || t0 + 1;
  const line = pts.map((p) => `${(((p.t - t0) / (t1 - t0 || 1)) * 196 + 2).toFixed(1)},${(36 - (((p[field] as number) - lo) / span) * 32).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 200 40" className="h-10 w-full" preserveAspectRatio="none" role="img" aria-label={`${field} trend this session`}>
      <polyline points={`2,40 ${line} 198,40`} fill={color} fillOpacity=".12" stroke="none" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Switches                                                            */
/* ------------------------------------------------------------------ */

export function Toggle({ sw, disabled, onChange, label }: { sw: Switch; disabled: boolean; onChange: (on: boolean) => void; label: string }) {
  const on = sw.state === 'on';
  return (
    <button
      role="switch"
      aria-checked={sw.state === 'unknown' ? 'mixed' : on}
      aria-label={label}
      disabled={disabled || sw.pending}
      onClick={() => onChange(!on)}
      className={clsx(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 disabled:cursor-not-allowed disabled:opacity-50',
        on ? 'border-brand-400/50 bg-brand-500/80' : 'border-white/10 bg-white/[0.06]',
      )}
    >
      <span className={clsx('absolute flex h-5 w-5 items-center justify-center rounded-full bg-white shadow transition-all', on ? 'left-[24px]' : 'left-[3px]')}>
        {sw.pending && <Loader2 className="h-3 w-3 animate-spin text-ink-900" />}
      </span>
    </button>
  );
}

export function LedBulb({ color, state }: { color: string; state: Switch['state'] }) {
  const on = state === 'on';
  return (
    <svg viewBox="0 0 40 52" className="h-12 w-9 shrink-0" aria-hidden>
      <defs>
        <radialGradient id={`led-${color}`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#ffffff" stopOpacity={on ? 0.9 : 0.15} />
          <stop offset=".35" stopColor={color} stopOpacity={on ? 1 : 0.35} />
          <stop offset="1" stopColor={color} stopOpacity={on ? 0.85 : 0.15} />
        </radialGradient>
        <filter id={`glow-${color}`} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      {on && <circle cx="20" cy="16" r="15" fill={color} opacity=".55" filter={`url(#glow-${color})`} />}
      <path d="M8 30 V16 a12 12 0 0 1 24 0 V30 Z" fill={`url(#led-${color})`} stroke={color} strokeOpacity={on ? 0.9 : 0.35} />
      <rect x="6" y="29" width="28" height="4" rx="1" fill="#475569" />
      <line x1="14" y1="33" x2="14" y2="50" stroke="#94a3b8" strokeWidth="1.6" />
      <line x1="26" y1="33" x2="26" y2="46" stroke="#94a3b8" strokeWidth="1.6" />
    </svg>
  );
}

export function PowerControl({ sw, disabled, onToggle }: { sw: Switch; disabled: boolean; onToggle: () => void }) {
  const active = sw.state === 'on';
  return (
    <button
      onClick={onToggle}
      disabled={disabled || sw.pending}
      aria-label={active ? 'Put ESP32 into standby' : 'Wake ESP32'}
      className="group flex flex-col items-center gap-2 disabled:cursor-not-allowed"
    >
      <span
        className={clsx(
          'relative flex h-20 w-20 items-center justify-center rounded-full border-2 transition',
          active ? 'border-brand-400/70 bg-brand-500/10 shadow-[0_0_32px_-4px_rgba(45,212,191,.55)]' : 'border-white/15 bg-white/[0.03]',
          !disabled && 'group-hover:scale-105',
          disabled && 'opacity-50',
        )}
      >
        {active && <span className="absolute inset-0 animate-ping rounded-full border border-brand-400/30" style={{ animationDuration: '2.4s' }} />}
        {sw.pending ? <Loader2 className="h-8 w-8 animate-spin text-brand-300" /> : <Power className={clsx('h-8 w-8', active ? 'text-brand-300' : 'text-slate-400')} />}
      </span>
      <span className="text-xs font-medium text-slate-300">{sw.state === 'unknown' ? 'Power' : active ? 'Standby' : 'Wake'}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Small bits                                                          */
/* ------------------------------------------------------------------ */

export function CopyText({ value }: { value?: string }) {
  const [done, setDone] = useState(false);
  if (!value) return <span className="text-slate-500">—</span>;
  return (
    <button
      className="group inline-flex items-center gap-1.5 font-mono text-slate-100 hover:text-brand-200"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          /* clipboard unavailable */
        }
      }}
      title="Copy"
    >
      {value}
      {done ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-500 group-hover:text-brand-300" />}
    </button>
  );
}

export function Bars({ count, tone }: { count: number; tone: string }) {
  return (
    <span className="flex h-4 items-end gap-[3px]" aria-hidden>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={clsx('w-[4px] rounded-sm', i <= count ? tone : 'bg-white/10')} style={{ height: `${i * 25}%` }} />
      ))}
    </span>
  );
}
