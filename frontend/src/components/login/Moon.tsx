'use client';

import { useEffect, useRef, useState } from 'react';
import { moonPhase, type MoonPhase } from '@/lib/moon';

/* ------------------------------------------------------------------ */
/*  Procedural lunar surface (equirectangular height + albedo maps)    */
/* ------------------------------------------------------------------ */

const TW = 1024;
const TH = 512;

interface Surface {
  height: Float32Array;
  albedo: Float32Array;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable (in x) fractal value noise. */
function makeFbm(rand: () => number, baseX: number, baseY: number, octaves: number) {
  const layers = Array.from({ length: octaves }, (_, o) => {
    const gx = baseX << o;
    const gy = baseY << o;
    const grid = new Float32Array((gx + 1) * (gy + 1)).map(() => rand());
    return { gx, gy, grid };
  });
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    for (const { gx, gy, grid } of layers) {
      const x = u * gx;
      const y = v * gy;
      const x0 = Math.floor(x);
      const y0 = Math.min(gy - 1, Math.floor(y));
      const fx = smooth(x - x0);
      const fy = smooth(y - y0);
      const xa = x0 % gx;
      const xb = (x0 + 1) % gx;
      const at = (xi: number, yi: number) => grid[yi * (gx + 1) + xi];
      const top = at(xa, y0) * (1 - fx) + at(xb, y0) * fx;
      const bot = at(xa, y0 + 1) * (1 - fx) + at(xb, y0 + 1) * fx;
      sum += (top * (1 - fy) + bot * fy) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

let surfaceCache: Surface | null = null;

function buildSurface(): Surface {
  if (surfaceCache) return surfaceCache;
  const rand = mulberry32(20261201);
  const height = new Float32Array(TW * TH);
  const albedo = new Float32Array(TW * TH);
  const mariaMask = new Float32Array(TW * TH);
  const detail = makeFbm(rand, 8, 4, 5);
  const mariaNoise = makeFbm(rand, 4, 2, 5);

  // Maria: a handful of large, roughly circular impact basins with ragged, noise-perturbed shores.
  const basins = Array.from({ length: 8 }, () => ({
    x: rand() * TW,
    y: TH * (0.3 + rand() * 0.4),
    r: 34 + rand() * 62,
  }));
  const raw = new Float32Array(TW * TH);
  for (let y = 0; y < TH; y++) {
    const lat = (y / TH - 0.5) * Math.PI;
    const sx = 1 / Math.max(0.3, Math.cos(lat));
    for (let x = 0; x < TW; x++) {
      const u = x / TW;
      const v = y / TH;
      let best = 9;
      for (const b of basins) {
        let dx = Math.abs(x - b.x);
        if (dx > TW / 2) dx = TW - dx;
        const d = Math.hypot(dx / sx, y - b.y) / b.r;
        if (d < best) best = d;
      }
      raw[y * TW + x] = best + (mariaNoise(u, v) - 0.5) * 1.1 + (detail(u, v) - 0.5) * 0.45;
    }
  }
  // Cap coverage at ~30% of the surface (close to the real near side).
  const sorted = Float32Array.from(raw).sort();
  const shore = sorted[Math.floor(sorted.length * 0.3)];

  // Base terrain: bright highlands with dark, low-lying maria.
  for (let y = 0; y < TH; y++) {
    for (let x = 0; x < TW; x++) {
      const u = x / TW;
      const v = y / TH;
      const i = y * TW + x;
      const maria = Math.min(1, Math.max(0, (shore - raw[i]) / 0.2 + 0.5));
      const d = detail(u, v);
      mariaMask[i] = maria;
      // highlands: bright & rough · maria: dark basaltic plains, smooth
      albedo[i] = 0.8 - 0.36 * maria + (d - 0.5) * 0.16 + (mariaNoise(u * 1.7, v) - 0.5) * 0.14 * maria;
      height[i] = (d - 0.5) * (2.4 - 1.8 * maria) - maria * 1.2;
    }
  }

  // Craters: power-law size distribution, many small and a few large.
  const count = 4200;
  for (let c = 0; c < count; c++) {
    // Real crater statistics: cumulative N(>r) ∝ r⁻² — mostly tiny, a few dozen large.
    const r = Math.min(40, 1.2 / Math.sqrt(1 - rand() * 0.9995));
    const cy = TH * (0.14 + rand() * 0.72);
    const cx = rand() * TW;
    // maria are younger, smoother surfaces: far fewer craters land there
    if (mariaMask[Math.floor(cy) * TW + Math.floor(cx)] > 0.5 && rand() < 0.75) continue;
    const lat = (cy / TH - 0.5) * Math.PI;
    const sx = Math.min(3.5, 1 / Math.max(0.2, Math.cos(lat)));
    const depth = r * (0.16 + rand() * 0.1);
    const rim = r * 0.045;
    const young = rand() < 0.08;
    const reach = 2.2;
    const y0 = Math.max(0, Math.floor(cy - r * reach));
    const y1 = Math.min(TH - 1, Math.ceil(cy + r * reach));
    const xr = Math.ceil(r * reach * sx);
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) / r;
      for (let dxp = -xr; dxp <= xr; dxp++) {
        const dx = dxp / (r * sx);
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > reach) continue;
        const x = (((Math.round(cx) + dxp) % TW) + TW) % TW;
        const i = y * TW + x;
        let h = 0;
        if (d < 1) h -= depth * (1 - d * d);
        h += rim * Math.exp(-(((d - 1) / 0.12) ** 2));
        if (d > 1) h += rim * 0.35 * Math.exp(-(d - 1) * 3);
        height[i] += h;
        if (young) albedo[i] += 0.16 * Math.exp(-d * 1.6);
      }
    }
  }
  for (let y = 0; y < TH; y++) {
    const lat = Math.abs((y / TH - 0.5) * 180);
    const f = lat < 55 ? 1 : Math.max(0, 1 - (lat - 55) / 25);
    if (f === 1) continue;
    for (let x = 0; x < TW; x++) height[y * TW + x] *= f;
  }

  // A few young ray craters (Tycho/Copernicus-like) — bright streaks that dominate at full moon.
  for (let c = 0; c < 2; c++) {
    const cx = rand() * TW;
    const cy = TH * (0.3 + rand() * 0.4);
    const lat = (cy / TH - 0.5) * Math.PI;
    const sx = 1 / Math.max(0.3, Math.cos(lat));
    const rays = 9 + Math.floor(rand() * 6);
    for (let k = 0; k < rays; k++) {
      const ang = rand() * Math.PI * 2;
      const len = 50 + rand() * 150;
      for (let step = 4; step < len; step += 0.7) {
        const x = (((Math.round(cx + Math.cos(ang) * step * sx) % TW) + TW) % TW);
        const y = Math.round(cy + Math.sin(ang) * step);
        if (y < 1 || y >= TH - 1) break;
        const fade = 0.045 * (1 - step / len) ** 1.5;
        albedo[y * TW + x] += fade;
        albedo[y * TW + ((x + 1) % TW)] += fade * 0.6;
        albedo[y * TW + ((x + TW - 1) % TW)] += fade * 0.3;
      }
    }
    for (let y = Math.max(0, Math.floor(cy - 14)); y < Math.min(TH, cy + 14); y++) {
      for (let dx = -Math.ceil(14 * sx); dx <= 14 * sx; dx++) {
        const d = Math.hypot(dx / sx, y - cy) / 12;
        if (d < 1) albedo[y * TW + ((((Math.round(cx) + dx) % TW) + TW) % TW)] += 0.1 * (1 - d * d);
      }
    }
  }
  surfaceCache = { height, albedo };
  return surfaceCache;
}

/* ------------------------------------------------------------------ */
/*  Orthographic sphere renderer                                       */
/* ------------------------------------------------------------------ */

interface Geometry {
  size: number;
  idx: Int32Array;
  lon: Float32Array;
  row: Int32Array;
  invCosLat: Float32Array;
  n: Float32Array; // nx, ny, nz
  e: Float32Array; // east tangent
  t: Float32Array; // north tangent
  edge: Float32Array; // anti-aliased disc alpha
}

function buildGeometry(size: number): Geometry {
  const R = size / 2 - 0.5;
  const idx: number[] = [];
  const lon: number[] = [];
  const row: number[] = [];
  const icl: number[] = [];
  const n: number[] = [];
  const e: number[] = [];
  const t: number[] = [];
  const edge: number[] = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5 - size / 2) / R;
      const y = (size / 2 - (j + 0.5)) / R;
      const r2 = x * x + y * y;
      if (r2 > 1.0) continue;
      const z = Math.sqrt(1 - r2);
      const la = Math.asin(y);
      const lo = Math.atan2(x, z);
      idx.push(j * size + i);
      lon.push(lo);
      row.push(Math.min(TH - 2, Math.max(1, Math.round((0.5 - la / Math.PI) * TH))));
      icl.push(1 / Math.max(0.25, Math.cos(la)));
      n.push(x, y, z);
      e.push(Math.cos(lo), 0, -Math.sin(lo));
      t.push(-Math.sin(la) * Math.sin(lo), Math.cos(la), -Math.sin(la) * Math.cos(lo));
      edge.push(Math.min(1, (1 - Math.sqrt(r2)) * R * 1.2));
    }
  }
  return {
    size,
    idx: Int32Array.from(idx),
    lon: Float32Array.from(lon),
    row: Int32Array.from(row),
    invCosLat: Float32Array.from(icl),
    n: Float32Array.from(n),
    e: Float32Array.from(e),
    t: Float32Array.from(t),
    edge: Float32Array.from(edge),
  };
}

function renderMoon(ctx: CanvasRenderingContext2D, img: ImageData, g: Geometry, s: Surface, phaseAngle: number, rotation: number) {
  const data = img.data;
  data.fill(0);
  // Sun direction as seen from the Moon: (0,0,-1) at new moon, (0,0,1) at full, +x lit while waxing.
  const Lx = Math.sin(phaseAngle);
  const Lz = -Math.cos(phaseAngle);
  const bump = 0.32;
  const TWO_PI = Math.PI * 2;
  const { height, albedo } = s;

  for (let k = 0; k < g.idx.length; k++) {
    let u = (g.lon[k] + rotation) / TWO_PI + 0.5;
    u -= Math.floor(u);
    const ux = Math.floor(u * TW) % TW;
    const vy = g.row[k];
    const c = vy * TW + ux;
    const l = vy * TW + ((ux + TW - 1) % TW);
    const r = vy * TW + ((ux + 1) % TW);
    const k3 = k * 3;
    const limb = Math.min(1, g.n[k3 + 2] * 1.6) ** 2;
    const dhE = ((height[r] - height[l]) / 2) * Math.min(2.2, g.invCosLat[k]) * bump * limb;
    const dhN = ((height[c - TW] - height[c + TW]) / 2) * bump * limb;

    let nx = g.n[k3] - dhE * g.e[k3] - dhN * g.t[k3];
    let ny = g.n[k3 + 1] - dhE * g.e[k3 + 1] - dhN * g.t[k3 + 1];
    let nz = g.n[k3 + 2] - dhE * g.e[k3 + 2] - dhN * g.t[k3 + 2];
    const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx *= inv;
    ny *= inv;
    nz *= inv;

    // Lommel–Seeliger reflectance: the real Moon looks evenly bright to the limb at full phase.
    const mu0 = nx * Lx + nz * Lz;
    const mu = Math.max(0.05, nz);
    const lit = mu0 > 0 ? (2 * mu0) / (mu0 + mu) : 0;
    const terminator = Math.min(1, Math.max(0, (g.n[k3] * Lx + g.n[k3 + 2] * Lz + 0.04) / 0.1));
    const a = albedo[c];
    const earthshine = 0.035;
    const I = Math.min(1.25, a * (lit * (0.35 + 0.65 * terminator) * 1.05 + earthshine));

    const p = g.idx[k] * 4;
    data[p] = Math.min(255, I * 236);
    data[p + 1] = Math.min(255, I * 231);
    data[p + 2] = Math.min(255, I * 219);
    data[p + 3] = 255 * g.edge[k];
  }
  ctx.putImageData(img, 0, 0);
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

/** One full surface revolution every 20 minutes — slow enough to feel ambient. */
const ROTATION_RAD_PER_SEC = (Math.PI * 2) / 1200;

export default function Moon({ className, showCaption = true }: { className?: string; showCaption?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<MoonPhase | null>(null);

  useEffect(() => {
    setPhase(moonPhase());
    const id = setInterval(() => setPhase(moonPhase()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !phase) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const surface = buildSurface();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let geometry: Geometry | null = null;
    let img: ImageData | null = null;
    const start = performance.now();
    let timer: ReturnType<typeof setInterval> | undefined;

    const draw = () => {
      if (!geometry || !img || document.visibilityState !== 'visible') return;
      const rot = reduced ? 0 : ((performance.now() - start) / 1000) * ROTATION_RAD_PER_SEC;
      renderMoon(ctx, img, geometry, surface, phase.angle, rot);
    };

    const resize = () => {
      const css = canvas.clientWidth;
      const size = Math.max(32, Math.round(css * Math.min(2, window.devicePixelRatio || 1)));
      if (geometry?.size === size) return;
      canvas.width = size;
      canvas.height = size;
      geometry = buildGeometry(size);
      img = ctx.createImageData(size, size);
      draw();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    if (!reduced) timer = setInterval(draw, 150);
    return () => {
      ro.disconnect();
      if (timer) clearInterval(timer);
    };
  }, [phase]);

  const glow = phase ? 0.08 + phase.illumination * 0.22 : 0;

  return (
    <div className={className}>
      <div className="relative aspect-square w-full">
        <div
          className="pointer-events-none absolute -inset-[45%] rounded-full"
          style={{ background: `radial-gradient(circle, rgba(255,246,220,${glow}) 0%, rgba(255,246,220,${glow * 0.35}) 30%, transparent 62%)` }}
        />
        <canvas
          ref={canvasRef}
          className="relative h-full w-full"
          role="img"
          aria-label={phase ? `The Moon today: ${phase.name}, ${Math.round(phase.illumination * 100)}% illuminated` : 'The Moon'}
        />
      </div>
      {showCaption && phase && (
        <p className="mt-3 hidden whitespace-nowrap text-center font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500 lg:block">
          {phase.name} · {Math.round(phase.illumination * 100)}% lit
        </p>
      )}
    </div>
  );
}

/**
 * Places the Moon on an arc across the upper sky. Horizontal position follows the lunar month
 * (new → full → new moves it left → right) and it rides highest at full moon.
 * The observer-specific altitude/azimuth would need the viewer's location, which a login page shouldn't ask for.
 */
export function PlacedMoon() {
  const [pos, setPos] = useState<{ t: number; lift: number } | null>(null);

  useEffect(() => {
    const update = () => {
      const p = moonPhase();
      setPos({ t: p.fraction, lift: Math.sin(Math.PI * p.fraction) });
    };
    update();
    const id = setInterval(update, 60_000);
    return () => clearInterval(id);
  }, []);

  if (!pos) return null;
  const vars = {
    '--moon-x-sm': `${66 + pos.t * 22}%`,
    '--moon-y-sm': `${30 - pos.lift * 12}px`,
    '--moon-x-lg': `${78 + pos.t * 12}%`,
    '--moon-y-lg': `${128 - pos.lift * 64}px`,
  } as React.CSSProperties;

  return (
    <div
      className="pointer-events-none absolute left-[var(--moon-x-sm)] top-[var(--moon-y-sm)] z-0 w-[84px] -translate-x-1/2 sm:w-[120px] lg:left-[var(--moon-x-lg)] lg:top-[var(--moon-y-lg)] lg:w-[clamp(130px,10vw,184px)]"
      style={vars}
    >
      <Moon className="animate-fade-up" />
    </div>
  );
}
