'use client';

import { LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Sample } from '@/lib/device-feed';

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

/* ------------------------------------------------------------------ */
/*  Full-screen helper                                                  */
/* ------------------------------------------------------------------ */

function useFullscreen<T extends HTMLElement>() {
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

function FullscreenButton({ full, onClick, dark }: { full: boolean; onClick: () => void; dark?: boolean }) {
  const Icon = full ? Minimize2 : Maximize2;
  return (
    <button
      onClick={onClick}
      className={`absolute right-3 top-3 z-10 rounded p-1 transition ${dark ? 'text-slate-500 hover:bg-white/10 hover:text-slate-200' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}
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

export function RealtimeChart({
  title, seriesName, samples, field, color = '#3b82c4', windowMs = 120_000, digits = 3,
}: { title: string; seriesName: string; samples: Sample[]; field: 'temperature' | 'humidity'; color?: string; windowMs?: number; digits?: number }) {
  const fs = useFullscreen<HTMLDivElement>();
  const chartEl = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const latest = useRef(samples);
  latest.current = samples;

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
      const pts = latest.current
        .filter((s) => typeof s[field] === 'number' && s.t >= now - windowMs - 5000)
        .map((s) => [s.t, s[field] as number]);
      const axis = niceAxis(pts.map((p) => p[1]));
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
            textStyle: { color: '#475569', fontSize: 12 },
          },
          tooltip: {
            trigger: 'axis',
            axisPointer: { type: 'line', lineStyle: { color: '#94a3b8', type: 'dashed' } },
            formatter: (params: unknown) => {
              const p = (params as Array<{ value: [number, number] }>)[0];
              if (!p) return '';
              return `<div style="font:12px var(--font-inter)"><div style="color:#64748b">${hms(p.value[0])}</div><b style="font-family:var(--font-mono)">${p.value[1].toFixed(digits)}</b> ${seriesName.split(',')[1] ?? ''}</div>`;
            },
          },
          xAxis: {
            type: 'time',
            min: now - windowMs,
            max: now,
            splitNumber: 4,
            axisLine: { lineStyle: { color: '#cbd5e1' } },
            axisTick: { show: false },
            splitLine: { show: true, lineStyle: { color: '#eef2f7' } },
            axisLabel: { color: '#64748b', formatter: (v: number) => hms(v), hideOverlap: true },
          },
          yAxis: {
            type: 'value',
            ...(axis ? { min: axis.min, max: axis.max, interval: axis.step } : { scale: true }),
            axisLine: { show: true, lineStyle: { color: '#cbd5e1' } },
            splitLine: { lineStyle: { color: '#eef2f7' } },
            axisLabel: { color: '#64748b', formatter: (v: number) => v.toFixed(axis?.decimals ?? 1) },
          },
          series: [
            {
              name: seriesName,
              type: 'line',
              data: pts,
              showSymbol: false,
              smooth: false,
              lineStyle: { color, width: 2 },
              itemStyle: { color },
              areaStyle: { color: `${color}14` },
            },
          ],
        },
        { notMerge: false, lazyUpdate: true },
      );
    };
    draw();
    const id = setInterval(draw, 1000);
    return () => clearInterval(id);
  }, [field, seriesName, color, windowMs, digits, samples]);

  return (
    <div ref={fs.ref} className="relative flex h-full flex-col rounded-lg bg-white shadow-sm">
      <FullscreenButton full={fs.full} onClick={fs.toggle} />
      <div className="px-5 pt-3">
        <h3 className="text-[15px] font-medium text-slate-800">{title}</h3>
        <p className="text-[13px] text-slate-500">Realtime - last {Math.round(windowMs / 60000)} minutes</p>
      </div>
      <div ref={chartEl} className="min-h-[220px] flex-1" role="img" aria-label={`${title} over the last ${Math.round(windowMs / 60000)} minutes`} />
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

export function NeonBarGauge({
  label, value, min, max, fill, digits = 3,
}: { label: string; value?: number; min: number; max: number; fill: [string, string]; digits?: number }) {
  const fs = useFullscreen<HTMLDivElement>();
  const pct = value === undefined ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)));
  const lit = Math.round(pct * BARS);
  const cyan = '#67e8f9';
  return (
    <div ref={fs.ref} className="relative flex h-full flex-col items-center justify-between rounded-lg bg-black px-6 py-5">
      <FullscreenButton full={fs.full} onClick={fs.toggle} dark />
      <div className="flex min-h-[44px] items-center">
        {value === undefined ? (
          <SevenSegment text="--.---" color={cyan} height={34} />
        ) : (
          <SevenSegment text={value.toFixed(digits)} color={cyan} height={34} />
        )}
      </div>

      <div className="relative flex flex-1 items-stretch gap-3 py-3">
        <div className="flex w-16 flex-col-reverse gap-[2px]" role="meter" aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
          {Array.from({ length: BARS }).map((_, i) => {
            const on = i < lit;
            const tone = i / BARS < 0.5 ? fill[0] : fill[1];
            return (
              <span
                key={i}
                className="h-[3px] w-full rounded-[1px] transition-colors duration-500"
                style={on ? { background: tone, boxShadow: `0 0 8px ${tone}` } : { background: `${fill[1]}1f` }}
              />
            );
          })}
        </div>
        <div className="flex flex-col justify-between py-0.5">
          <SevenSegment text={String(max)} color={cyan} height={16} ghost={false} />
          <SevenSegment text={String(min)} color={cyan} height={16} ghost={false} />
        </div>
      </div>

      <p className="text-center text-[15px] font-bold uppercase tracking-[0.12em]" style={{ color: cyan, textShadow: `0 0 10px ${cyan}`, fontFamily: 'var(--font-robot), var(--font-mono)' }}>
        {label}
      </p>
    </div>
  );
}
