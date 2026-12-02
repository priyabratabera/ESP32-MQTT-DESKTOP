'use client';

import clsx from 'clsx';
import { geoCentroid, geoDistance, geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo';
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
/** How far the fixed-length beam extends past the globe on each side (px in viewBox units). */
const BEAM_OVERHANG = 12;

/** How long the "<name> FOUND" read-out stays after the beam crosses the device. */
const FOUND_HOLD_MS = 2200;

export function CountryGlobe({
  country, size = 180, marker, onLockChange,
}: {
  country?: string;
  size?: number;
  marker?: { lat: number; lon: number };
  /** Called when the beam locks onto / releases the device marker. */
  onLockChange?: (locked: boolean) => void;
}) {
  const match = useMemo(
    () => (country ? countries.find((c) => c.properties.name.toLowerCase() === country.trim().toLowerCase()) : undefined),
    [country],
  );
  const landRef = useRef<SVGPathElement>(null);
  const gridRef = useRef<SVGPathElement>(null);
  const hiRef = useRef<SVGPathElement>(null);
  const hiGlowRef = useRef<SVGPathElement>(null);
  const beamRef = useRef<SVGGElement>(null);
  const trailRef = useRef<SVGRectElement>(null);
  const latRef = useRef<SVGTextElement>(null);
  const dotRef = useRef<SVGGElement>(null);
  const lockRef = useRef<SVGCircleElement>(null);
  const onLockRef = useRef(onLockChange);
  onLockRef.current = onLockChange;
  const maskRectRef = useRef<SVGRectElement>(null);
  const chordRef = useRef<SVGLineElement>(null);
  const [reduced, setReduced] = useState(false);
  const r = size / 2 - 4;
  const c = size / 2;
  const uid = useId().replace(/:/g, '');
  const TRAIL = r * 0.9;

  useEffect(() => {
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReduced(isReduced);
    const projection = geoOrthographic().scale(r).translate([c, c]).clipAngle(90);
    const path = geoPath(projection);
    // Start with the reported country (or Africa/Europe) facing the viewer, then spin eastward.
    const [lon0, lat0] = marker ? [marker.lon, marker.lat] : match ? geoCentroid(match) : [20, 15];
    const tilt = -Math.max(-30, Math.min(30, lat0 * 0.6));
    const start = performance.now();
    let raf = 0;
    let lastGlobe = 0;
    let lastLabel = 0;
    let dot: { y: number; visible: boolean } = { y: 0, visible: false };
    let foundAt = -Infinity;
    let wasShowing = false;

    const draw = (now: number) => {
      const elapsed = (now - start) / 1000;

      // Globe: ~30 fps is plenty for a slow spin.
      if (now - lastGlobe >= 33) {
        lastGlobe = now;
        projection.rotate([-lon0 + (isReduced ? 0 : elapsed * GLOBE_SPIN_DEG_PER_SEC), tilt]);
        gridRef.current?.setAttribute('d', path(graticule) ?? '');
        landRef.current?.setAttribute('d', countries.map((f) => path(f) ?? '').join(' '));
        if (match) {
          const d = path(match) ?? '';
          hiRef.current?.setAttribute('d', d);
          hiGlowRef.current?.setAttribute('d', d);
        }
        // live device dot — only on the visible hemisphere
        if (marker && dotRef.current) {
          const rot = projection.rotate();
          const visible = geoDistance([marker.lon, marker.lat], [-rot[0], -rot[1]]) < Math.PI / 2 - 0.05;
          const pt = projection([marker.lon, marker.lat]);
          dot = { y: pt ? pt[1] : 0, visible: visible && !!pt };
          dotRef.current.setAttribute('transform', pt ? `translate(${pt[0].toFixed(2)} ${pt[1].toFixed(2)})` : '');
          dotRef.current.style.opacity = dot.visible ? '1' : '0';
        }
      }

      // Scanner: every frame for a smooth sweep.
      if (!isReduced) {
        const phase = (elapsed % (SCAN_SECONDS * 2)) / SCAN_SECONDS; // 0..2
        const down = phase < 1;
        const p = down ? phase : 2 - phase;
        const y = c - r + p * 2 * r;
        beamRef.current?.setAttribute('transform', `translate(0 ${y.toFixed(2)})`);
        const ty = String(down ? y - TRAIL : y);
        const dir = down ? 'down' : 'up';
        trailRef.current?.setAttribute('y', ty);
        trailRef.current?.setAttribute('fill', `url(#${uid}-trail-${dir})`);
        maskRectRef.current?.setAttribute('y', ty);
        maskRectRef.current?.setAttribute('fill', `url(#${uid}-mask-${dir})`);
        // bright segment where the beam crosses the planet
        const half = Math.sqrt(Math.max(0, r * r - (y - c) * (y - c)));
        chordRef.current?.setAttribute('x1', (c - half).toFixed(2));
        chordRef.current?.setAttribute('x2', (c + half).toFixed(2));
        // lock-on: beam crosses the visible device dot
        if (marker && dot.visible && Math.abs(y - dot.y) < 2.5 && now - foundAt > FOUND_HOLD_MS) foundAt = now;
        const since = now - foundAt;
        const showing = since < FOUND_HOLD_MS;
        if (showing !== wasShowing) {
          wasShowing = showing;
          onLockRef.current?.(showing);
        }
        if (lockRef.current) {
          const k = showing ? Math.min(1, since / 500) : 1;
          lockRef.current.setAttribute('r', String(4 + k * 9));
          lockRef.current.style.opacity = showing ? String(1 - k) : '0';
        }

        if (now - lastLabel >= 90 && latRef.current) {
          lastLabel = now;
          const inv = projection.invert?.([c, Math.min(c + r - 0.5, Math.max(c - r + 0.5, y))]);
          const lat = inv ? inv[1] : NaN;
          latRef.current.textContent = Number.isFinite(lat) ? `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}` : '';
          // keep the latitude tag clear of the HUD corner brackets
          latRef.current.style.opacity = Math.abs(y - c) > r * 0.8 ? '0' : '1';
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      if (wasShowing) onLockRef.current?.(false);
    };
  }, [match, r, c, uid, TRAIL, marker?.lat, marker?.lon]);

  const x0 = c - r - BEAM_OVERHANG;
  const x1 = c + r + BEAM_OVERHANG;
  const br = r + 9; // HUD bracket offset
  const bl = 10; // HUD bracket arm length

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-full w-full overflow-visible"
      role="img"
      aria-label={match ? `Rotating globe highlighting ${match.properties.name}` : 'Rotating globe'}
    >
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
        {/* translucent scan layer trailing the beam: strongest at the beam, fading behind it */}
        <linearGradient id={`${uid}-trail-down`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#22c55e" stopOpacity="0" />
          <stop offset="1" stopColor="#22c55e" stopOpacity=".34" />
        </linearGradient>
        <linearGradient id={`${uid}-trail-up`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#22c55e" stopOpacity=".34" />
          <stop offset="1" stopColor="#22c55e" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-mask-down`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <linearGradient id={`${uid}-mask-up`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${uid}-trail-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={size} height={size}>
          <rect ref={maskRectRef} x={c - r} y={c - r} width={r * 2} height={TRAIL} fill={`url(#${uid}-mask-down)`} />
        </mask>
        <pattern id={`${uid}-lines`} width="4" height="3" patternUnits="userSpaceOnUse">
          <rect width="4" height="1" fill="#86efac" fillOpacity=".22" />
        </pattern>
        <linearGradient id={`${uid}-beam-fade`} gradientUnits="userSpaceOnUse" x1={x0} y1="0" x2={x1} y2="0">
          <stop offset="0" stopColor="#4ade80" stopOpacity=".15" />
          <stop offset=".08" stopColor="#4ade80" stopOpacity=".9" />
          <stop offset=".92" stopColor="#4ade80" stopOpacity=".9" />
          <stop offset="1" stopColor="#4ade80" stopOpacity=".15" />
        </linearGradient>
        <filter id={`${uid}-glow`} filterUnits="userSpaceOnUse" x={x0 - 10} y={-size} width={x1 - x0 + 20} height={size * 3}>
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
        <filter id={`${uid}-glow-text`} x="-20%" y="-80%" width="140%" height="260%">
          <feGaussianBlur stdDeviation=".7" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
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
        {!reduced && (
          <g>
            <rect ref={trailRef} x={c - r} y={c - r} width={r * 2} height={TRAIL} fill={`url(#${uid}-trail-down)`} />
            {/* scan-line texture inside the trail */}
            <rect x={c - r} y={c - r} width={r * 2} height={r * 2} fill={`url(#${uid}-lines)`} mask={`url(#${uid}-trail-mask)`} />
          </g>
        )}
      </g>
      <circle cx={c} cy={c} r={r} fill="none" stroke="#5eead4" strokeOpacity=".35" />

      {/* HUD corner brackets */}
      <g stroke="#5eead4" strokeOpacity=".45" strokeWidth="1.2" fill="none" strokeLinecap="round">
        <path d={`M${c - br} ${c - br + bl} V${c - br} H${c - br + bl}`} />
        <path d={`M${c + br - bl} ${c - br} H${c + br} V${c - br + bl}`} />
        <path d={`M${c - br} ${c + br - bl} V${c + br} H${c - br + bl}`} />
        <path d={`M${c + br - bl} ${c + br} H${c + br} V${c + br - bl}`} />
      </g>

      {/* Live device location */}
      {marker && (
        <g ref={dotRef} style={{ opacity: 0, transition: 'opacity .3s' }} aria-label={`Device location ${marker.lat.toFixed(2)}, ${marker.lon.toFixed(2)}`}>
          <circle r="3" fill="#ef4444" opacity=".5">
            <animate attributeName="r" values="3;9;3" dur="1.8s" repeatCount="indefinite" />
            <animate attributeName="opacity" values=".55;0;.55" dur="1.8s" repeatCount="indefinite" />
          </circle>
          <circle ref={lockRef} r="4" fill="none" stroke="#4ade80" strokeWidth="1.2" style={{ opacity: 0 }} />
          <circle r="3" fill="#ef4444" stroke="#fee2e2" strokeWidth=".8" />
        </g>
      )}

      {/* Fixed-length laser beam */}
      {!reduced && (
        <g ref={beamRef} transform={`translate(0 ${c - r})`}>
          {/* soft glow + core across the full fixed length */}
          <line x1={x0} x2={x1} y1="0" y2="0" stroke="#22c55e" strokeWidth="5" strokeOpacity=".45" filter={`url(#${uid}-glow)`} />
          <line x1={x0} x2={x1} y1="0" y2="0" stroke={`url(#${uid}-beam-fade)`} strokeWidth="1.4" />
          {/* brighter where it crosses the planet */}
          <line ref={chordRef} x1={c} x2={c} y1="0" y2="0" stroke="#dcfce7" strokeWidth="1.1" />
          {/* emitters */}
          {[x0, x1].map((x) => (
            <g key={x}>
              <rect x={x - 1.5} y={-5} width="3" height="10" rx="1" fill="#4ade80" />
              <circle cx={x} cy="0" r="3.2" fill="#4ade80" opacity=".35" filter={`url(#${uid}-glow)`} />
            </g>
          ))}
          {/* live latitude readout */}
          <g transform={`translate(${x1 - 4} -9)`}>
            <text ref={latRef} textAnchor="end" fontSize="8" fill="#bbf7d0" fontFamily="var(--font-mono)" letterSpacing=".5" />
          </g>
        </g>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Scanner HUD read-out ("<NAME> FOUND")                               */
/* ------------------------------------------------------------------ */

export function ScanReadout({ locked, name, active, offline = false }: { locked: boolean; name: string; active: boolean; offline?: boolean }) {
  const label = `${name.toUpperCase()} FOUND`;
  const [chars, setChars] = useState(0);
  useEffect(() => {
    if (!locked) return setChars(0);
    setChars(1);
    const id = setInterval(() => setChars((n) => (n >= label.length ? n : n + 1)), 30); // typewriter
    return () => clearInterval(id);
  }, [locked, label]);

  const text = locked ? label.slice(0, Math.max(1, chars)) : offline ? 'DEVICE OFFLINE' : active ? 'SCANNING' : 'NO LOCATION';
  return (
    <div
      className={clsx(
        'inline-flex min-h-7 max-w-full items-start gap-2 rounded-md border px-2.5 py-1.5 transition-all duration-300',
        locked
          ? 'border-green-500/70 bg-green-950/80 shadow-[0_0_18px_-4px_rgba(34,197,94,.7)]'
          : offline
            ? 'border-rose-500/30 bg-rose-950/30'
            : 'border-green-500/20 bg-green-950/30',
      )}
      role="status"
      aria-live="polite"
      aria-label={locked ? label : text}
    >
      <span className={clsx('mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full', locked ? 'bg-green-400' : offline ? 'bg-rose-500/70' : active ? 'animate-pulse bg-green-500/60' : 'bg-slate-600')} />
      <span
        className={clsx('min-w-0 whitespace-normal break-words text-[12px] font-bold uppercase leading-[1.35] tracking-[0.1em]', locked ? 'text-green-300' : offline ? 'text-rose-400/70' : 'text-green-500/50')}
        style={{ fontFamily: 'var(--font-robot), var(--font-mono)', textShadow: locked ? '0 0 8px rgba(74,222,128,.8)' : 'none' }}
      >
        {text}
        {locked && chars < label.length ? '_' : !locked && active ? '…' : ''}
      </span>
    </div>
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
      <text x="100" y="108" textAnchor="middle" fontSize={digits >= 3 ? 25 : 30} fontWeight="600" fill="#f8fafc" fontFamily="var(--font-inter)" style={{ fontVariantNumeric: 'tabular-nums' }}>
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
  const xy = (p: Sample) => `${(((p.t - t0) / (t1 - t0 || 1)) * 196 + 2).toFixed(1)},${(36 - (((p[field] as number) - lo) / span) * 32).toFixed(1)}`;
  // split into runs; a gap longer than 30 s (device offline) is left empty rather than interpolated
  const runs: Sample[][] = [];
  pts.forEach((p, i) => {
    if (i === 0 || p.t - pts[i - 1].t > 30_000) runs.push([]);
    runs[runs.length - 1].push(p);
  });
  return (
    <svg viewBox="0 0 200 40" className="h-10 w-full" preserveAspectRatio="none" role="img" aria-label={`${field} trend this session`}>
      {runs.map((run, i) => {
        const line = run.map(xy).join(' ');
        const x0 = xy(run[0]).split(',')[0];
        const x1 = xy(run[run.length - 1]).split(',')[0];
        return (
          <g key={i}>
            <polyline points={`${x0},40 ${line} ${x1},40`} fill={color} fillOpacity=".12" stroke="none" />
            <polyline points={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </g>
        );
      })}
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
      aria-label={active ? 'Turn device off' : 'Turn device on'}
      title={sw.error ?? undefined}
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
      <span className="text-xs font-medium text-slate-300">{sw.pending ? 'Sending…' : sw.state === 'unknown' ? 'Turn on' : active ? 'Turn off' : 'Turn on'}</span>
      <span className={clsx('text-[10px] uppercase tracking-wider', active ? 'text-brand-300' : 'text-slate-500')}>{sw.state === 'unknown' ? 'state unknown' : active ? 'is on' : 'is off'}</span>
      {sw.error && <span className="max-w-[140px] text-center text-[10px] leading-tight text-rose-300">{sw.error}</span>}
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
