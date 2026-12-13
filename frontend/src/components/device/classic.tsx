'use client';

import { LineChart } from 'echarts/charts';
import { AxisPointerComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Sample } from '@/lib/device-feed';

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, MarkLineComponent, AxisPointerComponent, CanvasRenderer]);

/* ------------------------------------------------------------------ */
/*  Full-screen helper                                                  */
/* ------------------------------------------------------------------ */

export function useFullscreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen?.();
  };
  return { ref, full, toggle };
}

export function FullscreenButton({ full, onClick, dark }: { full: boolean; onClick: () => void; dark?: boolean }) {
  const Icon = full ? Minimize2 : Maximize2;
  return (
    <button
      onClick={onClick}
      className={`absolute right-3 top-3 z-10 rounded p-1 transition [.card-header_&]:top-1/2 [.card-header_&]:-translate-y-1/2 ${dark ? 'text-slate-500 hover:bg-white/10 hover:text-slate-200' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}
      aria-label={full ? 'Exit full screen' : 'Full screen'}
      title={full ? 'Exit full screen' : 'Full screen'}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Real-time line chart (ECharts)                                     */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, '0');
const hms = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/** Tight, readable y-axis: padded data range snapped to a "nice" step, labels with matching precision. */
function niceAxis(values: number[]) {
  if (!values.length) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(0.5, (hi - lo) * 0.15);
  const span = hi - lo + pad * 2;
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50].find((st) => span / st <= 8) ?? 100;
  const min = Math.floor((lo - pad) / step) * step;
  const max = Math.ceil((hi + pad) / step) * step;
  const decimals = step < 1 ? 1 : 0;
  return { min: +min.toFixed(4), max: +max.toFixed(4), step, decimals };
}

/** Readings further apart than this are a gap (device offline) — the line is broken, not interpolated. */
export const GAP_MS = 30_000;

export function RealtimeChart({
  title, seriesName, samples, field, color = '#3b82c4', windowMs = 120_000, digits = 3, dark = false, framed = true,
}: {
  title: string;
  seriesName: string;
  samples: Sample[];
  field: 'temperature' | 'humidity';
  color?: string;
  windowMs?: number;
  digits?: number;
  /** Dark styling for use inside the dashboard's dark cards. */
  dark?: boolean;
  /** Render the white card frame, title and full-screen button. */
  framed?: boolean;
}) {
  const fs = useFullscreen<HTMLDivElement>();
  const chartEl = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const latest = useRef(samples);
  latest.current = samples;
  // shown over the plot when the window holds no readings (device silent / not reporting this metric)
  const [empty, setEmpty] = useState<string | null>(null);

  // init + resize
  useEffect(() => {
    if (!chartEl.current) return;
    const c = echarts.init(chartEl.current, undefined, { renderer: 'canvas' });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(chartEl.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  // draw (on new data + every second so the 2-minute window slides)
  useEffect(() => {
    const draw = () => {
      const c = chart.current;
      if (!c) return;
      const now = Date.now();
      const raw = latest.current.filter((s) => typeof s[field] === 'number' && s.t >= now - windowMs - 5000);
      const pts: Array<[number, number | null]> = [];
      raw.forEach((s, i) => {
        if (i > 0 && s.t - raw[i - 1].t > GAP_MS) pts.push([s.t - 1, null]); // break the line across gaps
        pts.push([s.t, s[field] as number]);
      });
      const axis = niceAxis(raw.map((s) => s[field] as number));
      const inWindow = raw.some((s) => s.t >= now - windowMs);
      let msg: string | null = null;
      if (!inWindow) {
        const last = [...latest.current].reverse().find((s) => typeof s[field] === 'number');
        if (last) {
          const mins = Math.floor((now - last.t) / 60_000);
          msg = `No new ${field} readings for ${mins >= 1 ? `${mins} min` : `${Math.round((now - last.t) / 1000)} s`}. Last: ${(last[field] as number).toFixed(digits)} at ${hms(last.t)}`;
        } else msg = `Waiting for the first ${field} reading…`;
      }
      setEmpty((prev) => (prev === msg ? prev : msg));
      const ink = dark ? { label: '#94a3b8', axis: 'rgba(148,163,184,.25)', grid: 'rgba(148,163,184,.08)', legend: '#cbd5e1' } : { label: '#64748b', axis: '#cbd5e1', grid: '#eef2f7', legend: '#475569' };
      c.setOption(
        {
          animation: false,
          grid: { left: 48, right: 20, top: 52, bottom: 32 },
          legend: {
            top: 14,
            data: [seriesName],
            icon: 'rect',
            itemWidth: 40,
            itemHeight: 12,
            textStyle: { color: ink.legend, fontSize: 12 },
          },
          tooltip: {
            trigger: 'axis',
            axisPointer: { type: 'line', lineStyle: { color: '#94a3b8', type: 'dashed' } },
            formatter: (params: unknown) => {
              // ECharts may pass a single object or an array, and an entry without a value
              // (e.g. when the tooltip refreshes during a redraw over an empty spot)
              const list = (Array.isArray(params) ? params : [params]) as Array<{ value?: unknown } | undefined>;
              const v = list[0]?.value;
              if (!Array.isArray(v) || typeof v[0] !== 'number' || typeof v[1] !== 'number') return '';
              return `<div style="font:12px var(--font-inter)"><div style="color:#64748b">${hms(v[0])}</div><b style="font-family:var(--font-mono)">${v[1].toFixed(digits)}</b> ${seriesName.split(',')[1] ?? ''}</div>`;
            },
          },
          xAxis: {
            type: 'time',
            min: now - windowMs,
            max: now,
            splitNumber: 4,
            axisLine: { lineStyle: { color: ink.axis } },
            axisTick: { show: false },
            splitLine: { show: true, lineStyle: { color: ink.grid } },
            axisLabel: { color: ink.label, formatter: (v: number) => hms(v), hideOverlap: true },
          },
          yAxis: {
            type: 'value',
            ...(axis ? { min: axis.min, max: axis.max, interval: axis.step } : { scale: true }),
            axisLine: { show: true, lineStyle: { color: ink.axis } },
            splitLine: { lineStyle: { color: ink.grid } },
            axisLabel: { color: ink.label, formatter: (v: number) => v.toFixed(axis?.decimals ?? 1) },
          },
          series: [
            {
              name: seriesName,
              type: 'line',
              data: pts,
              showSymbol: false,
              smooth: false,
              connectNulls: false,
              lineStyle: { color, width: 2 },
              itemStyle: { color },
              areaStyle: { color: `${color}${dark ? '22' : '14'}` },
            },
          ],
        },
        { notMerge: false, lazyUpdate: true },
      );
    };
    draw();
    const id = setInterval(draw, 1000);
    return () => clearInterval(id);
  }, [field, seriesName, color, windowMs, digits, samples, dark]);

  const overlay = empty && (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6" role="status">
      <p className={`max-w-sm rounded-md px-3 py-2 text-center text-[13px] ${dark ? 'bg-ink-900/80 text-slate-300' : 'bg-slate-50 text-slate-600 ring-1 ring-slate-200'}`}>{empty}</p>
    </div>
  );
  if (!framed) {
    return (
      <div className="relative h-full min-h-[220px] w-full">
        <div ref={chartEl} className="h-full min-h-[220px] w-full" role="img" aria-label={`${title} over the last ${Math.round(windowMs / 60000)} minutes`} />
        {overlay}
      </div>
    );
  }
  return (
    <div ref={fs.ref} className="relative flex h-full flex-col rounded-lg bg-white shadow-sm">
      <FullscreenButton full={fs.full} onClick={fs.toggle} />
      <div className="px-5 pt-3">
        <h3 className="text-[15px] font-medium text-slate-800">{title}</h3>
        <p className="text-[13px] text-slate-500">Realtime - last {Math.round(windowMs / 60000)} minutes</p>
      </div>
      <div className="relative min-h-[220px] flex-1">
        <div ref={chartEl} className="absolute inset-0" role="img" aria-label={`${title} over the last ${Math.round(windowMs / 60000)} minutes`} />
        {overlay}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Temperature + humidity together (two linked panels, one time axis) */
/* ------------------------------------------------------------------ */

/**
 * Fine-grained y-axis for spotting small changes: the scale hugs the data with a little headroom,
 * down to the sensor's resolution (DHT22: 0.1 °C / 0.1 %), instead of the usual ±0.5 padding.
 */
function fineAxis(values: number[], resolution: number) {
  if (!values.length) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(resolution * 1.5, (hi - lo) * 0.12);
  const span = hi - lo + pad * 2;
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20].find((st) => span / st <= 6) ?? 50;
  const min = Math.floor((lo - pad) / step) * step;
  const max = Math.ceil((hi + pad) / step) * step;
  const decimals = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  return { min: +min.toFixed(4), max: +max.toFixed(4), step, decimals };
}

const COMBINED = [
  { field: 'temperature' as const, label: 'Temperature', unit: '°C', color: '#d9480f', resolution: 0.1 },
  { field: 'humidity' as const, label: 'Humidity', unit: '%', color: '#1c7ed6', resolution: 0.1 },
];
const WINDOWS = [
  { ms: 2 * 60_000, label: '2 min' },
  { ms: 10 * 60_000, label: '10 min' },
  { ms: 30 * 60_000, label: '30 min' },
];

interface MetricStats { now: number; min: number; max: number; delta: number }

/**
 * Temperature and humidity in one chart: two stacked panels that share the time axis and the
 * hover crosshair, so a change in one can be read against the other at the same moment. Each panel
 * keeps its own unit and a scale fitted tightly to the data (no dual y-axis on one plot), and every
 * reading is marked, so even a 0.1 step is visible.
 */
export function CombinedRealtimeChart({ samples, digits = 2 }: { samples: Sample[]; digits?: number }) {
  const fs = useFullscreen<HTMLDivElement>();
  const chartEl = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const latest = useRef(samples);
  latest.current = samples;
  const [windowMs, setWindowMs] = useState(WINDOWS[1].ms);
  const [stats, setStats] = useState<Record<string, MetricStats | null>>({});
  const [empty, setEmpty] = useState<string | null>(null);

  useEffect(() => {
    if (!chartEl.current) return;
    const c = echarts.init(chartEl.current, undefined, { renderer: 'canvas' });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(chartEl.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const draw = () => {
      const c = chart.current;
      if (!c) return;
      const now = Date.now();
      const inRange = latest.current.filter((s) => s.t >= now - windowMs - 5000);
      const nextStats: Record<string, MetricStats | null> = {};

      const perMetric = COMBINED.map((m) => {
        const raw = inRange.filter((s) => typeof s[m.field] === 'number');
        const pts: Array<[number, number | null]> = [];
        raw.forEach((s, i) => {
          if (i > 0 && s.t - raw[i - 1].t > GAP_MS) pts.push([s.t - 1, null]);
          pts.push([s.t, s[m.field] as number]);
        });
        const vals = raw.filter((s) => s.t >= now - windowMs).map((s) => s[m.field] as number);
        nextStats[m.field] = vals.length
          ? { now: vals[vals.length - 1], min: Math.min(...vals), max: Math.max(...vals), delta: vals[vals.length - 1] - vals[0] }
          : null;
        return { m, pts, axis: fineAxis(raw.map((s) => s[m.field] as number), m.resolution) };
      });

      setStats(nextStats);
      const msg = Object.values(nextStats).every((s) => !s)
        ? latest.current.length
          ? `No readings in the last ${WINDOWS.find((w) => w.ms === windowMs)?.label}. Last at ${hms(latest.current[latest.current.length - 1].t)}`
          : 'Waiting for the first reading…'
        : null;
      setEmpty((prev) => (prev === msg ? prev : msg));

      const ink = { label: '#64748b', axis: '#cbd5e1', grid: '#eef2f7' };
      c.setOption(
        {
          animation: false,
          axisPointer: { link: [{ xAxisIndex: 'all' }], label: { backgroundColor: '#475569' } },
          grid: [
            { left: 64, right: 24, top: 18, height: '38%' },
            { left: 64, right: 24, bottom: 30, height: '38%' },
          ],
          tooltip: {
            trigger: 'axis',
            axisPointer: { type: 'line', lineStyle: { color: '#94a3b8', type: 'dashed' } },
            formatter: (params: unknown) => {
              const p = (params as Array<{ axisValue: number }>)[0];
              if (!p) return '';
              const t = Number(p.axisValue);
              // nearest reading to the crosshair, so both values come from the same moment
              let best: Sample | null = null;
              for (const s of latest.current) if (!best || Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
              if (!best || Math.abs(best.t - t) > GAP_MS) return '';
              const row = (m: (typeof COMBINED)[number]) => {
                const v = best![m.field];
                return `<div style="display:flex;gap:8px;align-items:center"><span style="width:10px;height:3px;border-radius:2px;background:${m.color}"></span><span style="color:#475569;min-width:84px">${m.label}</span><b style="font-family:var(--font-mono)">${typeof v === 'number' ? v.toFixed(digits) : '—'}</b> ${m.unit}</div>`;
              };
              return `<div style="font:12px var(--font-inter)"><div style="color:#64748b;margin-bottom:4px">${hms(best.t)}</div>${COMBINED.map(row).join('')}</div>`;
            },
          },
          xAxis: perMetric.map((_, i) => ({
            type: 'time',
            gridIndex: i,
            min: now - windowMs,
            max: now,
            splitNumber: 5,
            axisLine: { lineStyle: { color: ink.axis } },
            axisTick: { show: false },
            splitLine: { show: true, lineStyle: { color: ink.grid } },
            axisLabel: { show: i === perMetric.length - 1, color: ink.label, formatter: (v: number) => hms(v), hideOverlap: true },
          })),
          yAxis: perMetric.map(({ m, axis }, i) => ({
            type: 'value',
            gridIndex: i,
            name: `${m.label} (${m.unit})`,
            nameLocation: 'middle',
            nameGap: 48,
            nameTextStyle: { color: '#334155', fontSize: 11, fontWeight: 500 },
            ...(axis ? { min: axis.min, max: axis.max, interval: axis.step } : { scale: true }),
            axisLine: { show: true, lineStyle: { color: ink.axis } },
            splitLine: { lineStyle: { color: ink.grid } },
            axisLabel: { color: ink.label, formatter: (v: number) => v.toFixed(axis?.decimals ?? 1) },
          })),
          series: perMetric.map(({ m, pts }, i) => ({
            name: m.label,
            type: 'line',
            xAxisIndex: i,
            yAxisIndex: i,
            data: pts,
            showSymbol: pts.length <= 240,
            symbol: 'circle',
            symbolSize: 4,
            connectNulls: false,
            lineStyle: { color: m.color, width: 2 },
            itemStyle: { color: m.color, borderColor: '#fff', borderWidth: 1 },
            areaStyle: { color: `${m.color}12`, origin: 'start' },
            markLine: {
              silent: true,
              symbol: 'none',
              lineStyle: { color: m.color, opacity: 0.45, type: 'dashed', width: 1 },
              label: { color: ink.label, fontSize: 10, position: 'insideEndTop', formatter: (p: { name: string; value: number }) => `${p.name} ${Number(p.value).toFixed(digits)}` },
              data: pts.some((p) => p[1] !== null) ? [{ type: 'max', name: 'max' }, { type: 'min', name: 'min', label: { position: 'insideEndBottom' } }] : [],
            },
          })),
        },
        { notMerge: false, lazyUpdate: true },
      );
    };
    draw();
    const id = setInterval(draw, 1000);
    return () => clearInterval(id);
  }, [windowMs, samples, digits]);

  return (
    <div ref={fs.ref} className="relative flex h-full flex-col rounded-lg bg-white shadow-sm">
      <FullscreenButton full={fs.full} onClick={fs.toggle} />
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2 px-5 pr-12 pt-3">
        <div>
          <h3 className="text-[15px] font-medium text-slate-800">Temperature &amp; Humidity</h3>
          <p className="text-[13px] text-slate-500">Realtime · shared time axis · scales fitted to the data so small changes show</p>
        </div>
        <div className="flex flex-wrap gap-2" aria-live="polite">
          {COMBINED.map((m) => {
            const s = stats[m.field];
            const sign = s && s.delta > 0 ? '+' : '';
            return (
              <div key={m.field} className="rounded-md bg-slate-50 px-3 py-1.5 ring-1 ring-slate-200">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <span className="h-[3px] w-3 rounded-full" style={{ background: m.color }} /> {m.label}
                </div>
                <div className="font-mono text-[15px] font-semibold tabular-nums text-slate-800">
                  {s ? s.now.toFixed(digits) : '—'} <span className="text-[11px] font-normal text-slate-500">{m.unit}</span>
                </div>
                <div className="font-mono text-[10.5px] tabular-nums text-slate-500">
                  {s ? (
                    <>
                      Δ {sign}{s.delta.toFixed(digits)} · range {(s.max - s.min).toFixed(digits)}
                    </>
                  ) : (
                    'no data'
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="ml-auto inline-flex rounded-md bg-slate-100 p-0.5 text-[12px]" role="group" aria-label="Time window">
          {WINDOWS.map((w) => (
            <button
              key={w.ms}
              onClick={() => setWindowMs(w.ms)}
              aria-pressed={windowMs === w.ms}
              className={`rounded px-2.5 py-1 transition ${windowMs === w.ms ? 'bg-white font-medium text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>
      <div className="relative min-h-[300px] flex-1">
        <div
          ref={chartEl}
          className="absolute inset-0"
          role="img"
          aria-label={`Temperature and humidity over the last ${WINDOWS.find((w) => w.ms === windowMs)?.label}${stats.temperature ? `: temperature ${stats.temperature.now.toFixed(digits)} °C` : ''}${stats.humidity ? `, humidity ${stats.humidity.now.toFixed(digits)} %` : ''}`}
        />
        {empty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6" role="status">
            <p className="max-w-sm rounded-md bg-slate-50 px-3 py-2 text-center text-[13px] text-slate-600 ring-1 ring-slate-200">{empty}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Seven-segment digits (SVG)                                          */
/* ------------------------------------------------------------------ */

const SEGMENTS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': '',
};
// segment polygons in a 12 × 22 cell
const SEG_PATH: Record<string, string> = {
  a: 'M2.2 1 H9.8 L8.6 2.4 H3.4 Z',
  b: 'M10.2 1.4 V10.2 L9 9.2 V2.6 Z',
  c: 'M10.2 11.8 V20.6 L9 19.4 V12.8 Z',
  d: 'M2.2 21 H9.8 L8.6 19.6 H3.4 Z',
  e: 'M1.8 11.8 V20.6 L3 19.4 V12.8 Z',
  f: 'M1.8 1.4 V10.2 L3 9.2 V2.6 Z',
  g: 'M2.4 11 L3.4 10.2 H8.6 L9.6 11 L8.6 11.8 H3.4 Z',
};

export function SevenSegment({ text, color, height = 40, ghost = true }: { text: string; color: string; height?: number; ghost?: boolean }) {
  const cells: Array<{ ch: string; dot: boolean }> = [];
  for (const ch of text) {
    if (ch === '.' && cells.length) cells[cells.length - 1].dot = true;
    else cells.push({ ch, dot: false });
  }
  const w = cells.length * 13 + 3;
  return (
    <svg viewBox={`0 0 ${w} 22`} style={{ height, width: (height / 22) * w }} role="img" aria-label={text}>
      <defs>
        <filter id={`seg-glow-${color.replace('#', '')}`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation=".8" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g transform="skewX(-6) translate(2 0)">
        {cells.map((cell, i) => {
          const on = SEGMENTS[cell.ch] ?? '';
          return (
            <g key={i} transform={`translate(${i * 13} 0)`}>
              {Object.entries(SEG_PATH).map(([k, d]) =>
                on.includes(k) ? (
                  <path key={k} d={d} fill={color} filter={`url(#seg-glow-${color.replace('#', '')})`} />
                ) : ghost ? (
                  <path key={k} d={d} fill={color} opacity=".07" />
                ) : null,
              )}
              <rect
                x="10.9"
                y="19.2"
                width="2.2"
                height="2.2"
                rx=".3"
                fill={color}
                opacity={cell.dot ? 1 : ghost ? 0.07 : 0}
                filter={cell.dot ? `url(#seg-glow-${color.replace('#', '')})` : undefined}
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Neon segmented bar gauge                                            */
/* ------------------------------------------------------------------ */

const BARS = 46;

type RangeMode = 'auto' | 'full';

/**
 * AUTO range: a window around recent readings (at least `minSpan` wide) so small real changes
 * are visible. Uses hysteresis — the window only moves when the value nears an edge — so the
 * scale doesn't jitter on every message.
 */
function useAutoRange(values: number[], current: number | undefined, minSpan: number, bounds: [number, number]) {
  const range = useRef<[number, number] | null>(null);
  const all = current === undefined ? values : [...values, current];
  if (!all.length) return null;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const r = range.current;
  const margin = (r ? r[1] - r[0] : minSpan) * 0.12;
  if (!r || lo < r[0] + margin || hi > r[1] - margin || r[1] - r[0] > Math.max(minSpan, (hi - lo) * 3)) {
    const span = Math.max(minSpan, (hi - lo) * 1.6);
    const mid = (lo + hi) / 2;
    let a = Math.floor(mid - span / 2);
    let b = Math.ceil(mid + span / 2);
    if (a < bounds[0]) [a, b] = [bounds[0], bounds[0] + (b - a)];
    if (b > bounds[1]) [a, b] = [bounds[1] - (b - a), bounds[1]];
    range.current = [a, b];
  }
  return range.current;
}

export function NeonBarGauge({
  label, value, min, max, fill, digits = 3, history = [], minSpan, updatedAt,
}: {
  label: string;
  value?: number;
  /** Full sensor range. */
  min: number;
  max: number;
  fill: [string, string];
  digits?: number;
  /** Recent readings, used to size the AUTO range. */
  history?: number[];
  /** Narrowest AUTO window (in the reading's unit). */
  minSpan: number;
  /** Receive time of the latest reading — each new message flashes the gauge. */
  updatedAt?: number;
}) {
  const fs = useFullscreen<HTMLDivElement>();
  const [mode, setMode] = useState<RangeMode>('auto');
  const auto = useAutoRange(history, value, minSpan, [min, max]);
  const [lo, hi] = mode === 'auto' && auto ? auto : [min, max];

  const exact = value === undefined ? 0 : Math.min(1, Math.max(0, (value - lo) / (hi - lo))) * BARS;
  const full = Math.floor(exact);
  const partial = exact - full; // brightness of the top, partially-lit segment

  // change marker + flash on every new message
  const prev = useRef<{ v?: number; at?: number }>({});
  const [delta, setDelta] = useState<{ d: number; key: number } | null>(null);
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (updatedAt === undefined || updatedAt === prev.current.at) return;
    if (prev.current.v !== undefined && value !== undefined && value !== prev.current.v) {
      setDelta({ d: value - prev.current.v, key: updatedAt });
    }
    prev.current = { v: value, at: updatedAt };
    setFlash(updatedAt);
    const t = setTimeout(() => setFlash(0), 450);
    return () => clearTimeout(t);
  }, [updatedAt, value]);
  useEffect(() => {
    if (!delta) return;
    const t = setTimeout(() => setDelta(null), 2500);
    return () => clearTimeout(t);
  }, [delta]);

  const cyan = '#67e8f9';
  const fmtScale = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

  return (
    <div ref={fs.ref} className="relative flex h-full flex-col items-center justify-between rounded-lg bg-black px-6 py-5">
      <FullscreenButton full={fs.full} onClick={fs.toggle} dark />
      <button
        onClick={() => setMode((m) => (m === 'auto' ? 'full' : 'auto'))}
        className="absolute left-3 top-3 z-10 rounded border px-1.5 py-0.5 text-[9px] font-bold tracking-[0.15em] transition hover:bg-white/5"
        style={{ color: cyan, borderColor: `${cyan}55`, fontFamily: 'var(--font-robot), var(--font-mono)' }}
        title={mode === 'auto' ? 'Auto range: zoomed around recent readings. Click for full sensor range.' : 'Full sensor range. Click for auto range.'}
        aria-label={`Scale: ${mode === 'auto' ? 'auto range' : 'full range'}. Toggle`}
      >
        {mode === 'auto' ? 'AUTO' : 'FULL'}
      </button>

      <div className="relative flex min-h-[44px] items-center">
        <SevenSegment text={value === undefined ? '--.---' : value.toFixed(digits)} color={cyan} height={34} />
        {delta && (
          <span
            key={delta.key}
            className="absolute -bottom-3 right-0 animate-fade-up font-mono text-[10px] font-semibold tabular-nums"
            style={{ color: delta.d > 0 ? '#fda4af' : '#93c5fd' }}
            aria-live="polite"
          >
            {delta.d > 0 ? '▲ +' : '▼ '}
            {delta.d.toFixed(digits)}
          </span>
        )}
      </div>

      <div className="relative flex flex-1 items-stretch gap-3 py-3">
        <div className="flex w-16 flex-col-reverse gap-[2px]" role="meter" aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={value} aria-label={`${label} (${mode} range)`}>
          {Array.from({ length: BARS }).map((_, i) => {
            const tone = i / BARS < 0.5 ? fill[0] : fill[1];
            const level = i < full ? 1 : i === full ? partial : 0;
            const isTop = level > 0 && (i === full || (i === full - 1 && partial === 0));
            return (
              <span key={i} className="relative h-[3px] w-full rounded-[1px]" style={{ background: `${fill[1]}1f` }}>
                <span
                  className="absolute inset-0 rounded-[1px] transition-[opacity,box-shadow] duration-500"
                  style={{
                    background: isTop && flash ? '#ffffff' : tone,
                    opacity: level,
                    boxShadow: level > 0 ? `0 0 ${isTop && flash ? 14 : 8}px ${tone}` : 'none',
                  }}
                />
              </span>
            );
          })}
        </div>
        <div className="flex flex-col justify-between py-0.5">
          <SevenSegment text={fmtScale(hi)} color={cyan} height={16} ghost={false} />
          <SevenSegment text={fmtScale(lo)} color={cyan} height={16} ghost={false} />
        </div>
      </div>

      <p className="text-center text-[15px] font-bold uppercase tracking-[0.12em]" style={{ color: cyan, textShadow: `0 0 10px ${cyan}`, fontFamily: 'var(--font-robot), var(--font-mono)' }}>
        {label}
      </p>
    </div>
  );
}
