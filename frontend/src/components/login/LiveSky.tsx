'use client';

import { Crosshair, Loader2, MapPin, Telescope } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import Moon from '@/components/login/Moon';
import {
  approximateObserver, computeBodies, forgetPreciseObserver, localSiderealDeg, makeView, project, requestPreciseObserver,
  chooseFacing, compassName, skyLook, skyPhase, starColor, toHorizontal, type Observer, type SkyBodies, type SkyLook, type View,
} from '@/lib/sky/sky';

type Catalog = typeof import('@/lib/sky/catalog');

const RECOMPUTE_MS = 15_000; // the sky turns 0.06° in 15 s — imperceptible between updates
/** Below lg the sign-in form follows the scene, so the sky ends roughly where the form starts. */
const HORIZON_MOBILE = (w: number, h: number) => (w / h < 0.8 ? 0.64 : 0.9);
const PHASE_LABEL = {
  day: 'Daytime — stars are hidden by daylight',
  golden: 'Golden hour',
  civil: 'Civil twilight — brightest stars appearing',
  nautical: 'Nautical twilight',
  astronomical: 'Astronomical twilight',
  night: 'Night — dark sky',
} as const;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const D2R = Math.PI / 180;

interface Meteor { x: number; y: number; vx: number; vy: number; len: number; width: number; age: number; life: number }

function vec(alt: number, az: number): [number, number, number] {
  return [Math.cos(alt * D2R) * Math.sin(az * D2R), Math.cos(alt * D2R) * Math.cos(az * D2R), Math.sin(alt * D2R)];
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Opacity of an object of magnitude `mag` under a sky whose faintest visible magnitude is `lim`. */
const visibility = (mag: number, lim: number) => clamp01(lim - mag + 0.4);

function altaz(v: [number, number, number]): [number, number] {
  const n = Math.hypot(...v);
  return [Math.asin(v[2] / n) / D2R, ((Math.atan2(v[0], v[1]) / D2R) % 360 + 360) % 360];
}

/**
 * Full-screen background showing the sky as it is right now above the viewer: real stars,
 * constellations, Milky Way, planets and the Moon (with real phase and tilt).
 */
export default function LiveSky() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [observer, setObserver] = useState<Observer | null>(null);
  const [bodies, setBodies] = useState<SkyBodies | null>(null);
  const [moonPos, setMoonPos] = useState<{ x: number; y: number; rot: number; size: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [facing, setFacing] = useState<number | null>(null);

  useEffect(() => setObserver(approximateObserver()), []);

  useEffect(() => {
    if (!observer) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cat: Catalog | null = null;
    let cancelled = false;
    let raf = 0;
    let dpr = 1;
    let view: View;

    // horizontal coordinates (recomputed every RECOMPUTE_MS)
    let starAlt = new Float32Array(0);
    let starAz = new Float32Array(0);
    let sky: SkyBodies | null = null;
    // screen-space caches (re-projected on recompute / resize)
    let sx = new Float32Array(0);
    let sy = new Float32Array(0);
    let sVisible = new Uint8Array(0);
    let linesPath = new Path2D();
    let mwPaths: Path2D[] = [new Path2D(), new Path2D(), new Path2D()];
    let groundPath = new Path2D();
    let horizonPath = new Path2D();
    let compass: Array<{ x: number; y: number; t: string }> = [];
    let planets: Array<{ x: number; y: number; r: number; color: string; name: string; mag: number }> = [];
    let look: SkyLook = skyLook(-90);
    let sunAlt = -90;
    let sunScreen: { x: number; y: number } | null = null; // real Sun position (null when off-screen / set)
    let glowAt = { x: 0, y: 0 }; // sky-glow centre: Sun, or the point on the horizon below it
    let horizonY = 0;
    let zenithY = 0;
    const twinkle = new Float32Array(2000).map(() => Math.random() * Math.PI * 2);
    const meteors: Meteor[] = [];
    let nextMeteor = performance.now() + 1500;
    let last = performance.now();

    const recomputeHorizontal = () => {
      if (!cat) return;
      const date = new Date();
      const lst = localSiderealDeg(date, observer.lon);
      const n = cat.STARS.length;
      starAlt = new Float32Array(n);
      starAz = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const [a, z] = toHorizontal(cat.STARS[i][0], cat.STARS[i][1], observer.lat, lst);
        starAlt[i] = a;
        starAz[i] = z;
      }
      sky = computeBodies(date, observer);
      setBodies(sky);
      setNow(date);
      reproject(lst);
    };

    const reproject = (lst = localSiderealDeg(new Date(), observer.lon)) => {
      if (!cat) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      // The sign-in panel covers the right 480–520 px on large screens (lg/xl breakpoints).
      const panel = w >= 1280 ? 520 : w >= 1024 ? 480 : 0;
      const facing = chooseFacing(sky, observer.lat);
      // narrow (portrait) screens get a wider field so the Sun / Moon are not pushed off the sides
      const narrow = Math.max(0.5, Math.min(1, (w - panel) / (0.9 * h)));
      view = makeView(w, h, observer.lat, w - panel, facing.az, facing.alt0, Math.max(0.35, facing.zoom * narrow), panel ? 0.97 : HORIZON_MOBILE(w, h));
      setFacing(facing.az);
      horizonY = project(view, 0, view.az0)[1];
      zenithY = project(view, 90, view.az0)[1];
      const n = starAlt.length;
      sx = new Float32Array(n);
      sy = new Float32Array(n);
      sVisible = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (starAlt[i] < 0) continue;
        const [x, y, f] = project(view, starAlt[i], starAz[i]);
        if (f < -0.2 || x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
        sx[i] = x;
        sy[i] = y;
        sVisible[i] = 1;
      }
      // constellation figures
      linesPath = new Path2D();
      for (const seg of cat.LINES) {
        let pen = false;
        for (let k = 0; k < seg.length; k += 2) {
          const [alt, az] = toHorizontal(seg[k], seg[k + 1], observer.lat, lst);
          const [x, y, f] = project(view, alt, az);
          if (f < -0.3 || alt < -5) {
            pen = false;
            continue;
          }
          if (pen) linesPath.lineTo(x, y);
          else linesPath.moveTo(x, y);
          pen = true;
        }
      }
      // Milky Way
      mwPaths = [new Path2D(), new Path2D(), new Path2D()];
      for (const [level, ring] of cat.MILKY_WAY) {
        const p = mwPaths[level];
        let ok = true;
        const pts: number[] = [];
        for (let k = 0; k < ring.length; k += 2) {
          const [alt, az] = toHorizontal(ring[k], ring[k + 1], observer.lat, lst);
          const [x, y, f] = project(view, alt, az);
          if (f < -0.6) {
            ok = false;
            break;
          }
          pts.push(x, y);
        }
        if (!ok) continue;
        p.moveTo(pts[0], pts[1]);
        for (let k = 2; k < pts.length; k += 2) p.lineTo(pts[k], pts[k + 1]);
        p.closePath();
      }
      // horizon + ground
      groundPath = new Path2D();
      horizonPath = new Path2D();
      // Trace the horizon only across the half of the sky in front of the viewer; points behind
      // project above the screen and would make the ground polygon cover the sky.
      const hz: Array<[number, number]> = [];
      for (let az = view.az0 - 89; az <= view.az0 + 89; az += 1) {
        const [x, y, f] = project(view, 0, az);
        if (f > 0.02) hz.push([x, y]);
      }
      horizonPath.moveTo(hz[0][0], hz[0][1]);
      groundPath.moveTo(-50, hz[0][1]);
      for (const [x, y] of hz) {
        horizonPath.lineTo(x, y);
        groundPath.lineTo(x, y);
      }
      groundPath.lineTo(w + 50, hz[hz.length - 1][1]);
      groundPath.lineTo(w + 50, h + 50);
      groundPath.lineTo(-50, h + 50);
      groundPath.closePath();
      compass = [];
      for (let i = 0; i < 8; i++) {
        const [x, y, f] = project(view, 0, i * 45);
        if (f > 0 && x > 30 && x < w - 30 && y < h + 5) compass.push({ x, y, t: COMPASS[i] });
      }
      // planets, sun glow, moon
      planets = [];
      const visibleNames: string[] = [];
      if (sky) {
        for (const p of sky.planets) {
          if (p.alt < 0) continue;
          const [x, y, f] = project(view, p.alt, p.az);
          if (f < 0 || x < 0 || x > w || y < 0 || y > h) continue;
          planets.push({ x, y, r: Math.max(1.6, 3.2 - 0.45 * p.mag), color: p.color, name: p.name, mag: p.mag });
          if (visibility(p.mag, skyLook(sky.sun.alt).limitingMag) > 0.3) visibleNames.push(p.name);
        }
        sunAlt = sky.sun.alt;
        look = skyLook(sunAlt);
        const [gx, gy] = project(view, Math.max(0, sunAlt), sky.sun.az);
        glowAt = { x: gx, y: gy };
        const [ux, uy, uf] = project(view, sunAlt, sky.sun.az);
        sunScreen = sunAlt > -1 && uf > 0 && ux > -200 && ux < w + 200 && uy > -200 && uy < h + 200 ? { x: ux, y: uy } : null;
        if (sunAlt > 0) visibleNames.unshift('the Sun');
        const m = sky.moon;
        const [mx, my, mf] = project(view, m.alt, m.az);
        const size = Math.round(Math.max(64, Math.min(120, w * 0.075)));
        if (m.alt > -0.3 && mf > 0 && mx > -size && mx < w + size && my > -size && my < h) {
          // tilt: the lit limb points toward the Sun along the great circle Moon→Sun
          const mv = vec(m.alt, m.az);
          const sv = vec(sky.sun.alt, sky.sun.az);
          const dot = mv[0] * sv[0] + mv[1] * sv[1] + mv[2] * sv[2];
          const t: [number, number, number] = [sv[0] - dot * mv[0], sv[1] - dot * mv[1], sv[2] - dot * mv[2]];
          const tn = Math.hypot(...t) || 1;
          const [palt, paz] = altaz([mv[0] + (0.04 * t[0]) / tn, mv[1] + (0.04 * t[1]) / tn, mv[2] + (0.04 * t[2]) / tn]);
          const [px, py] = project(view, palt, paz);
          const towardSun = (Math.atan2(py - my, px - mx) * 180) / Math.PI;
          // renderer lights +x while waxing, −x while waning
          const rot = m.phaseDeg < 180 ? towardSun : towardSun + 180;
          setMoonPos({ x: mx, y: my, rot, size });
        } else {
          setMoonPos(null);
        }
      }
      for (let i = 0; i < n; i++) {
        if (sVisible[i] && cat.STARS[i][4] && cat.STARS[i][2] < 1.6 && visibility(cat.STARS[i][2], look.limitingMag) > 0.3) visibleNames.push(cat.STARS[i][4]!);
      }
      canvas.setAttribute('aria-label', `Sky now, facing ${compassName(view.az0)}${visibleNames.length ? `: ${visibleNames.join(', ')}` : ''}`);
    };

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      reproject();
      if (reduced) frame(performance.now());
    };

    const spawnMeteor = () => {
      const angle = Math.PI * 0.79 + (Math.random() - 0.5) * 0.12;
      const speed = 650 + Math.random() * 750;
      meteors.push({
        x: view.w * (0.15 + Math.random()),
        y: -40 + Math.random() * view.h * 0.4,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 90 + Math.random() * 200,
        width: 1 + Math.random() * 1.4,
        age: 0,
        life: 0.55 + Math.random() * 0.75,
      });
    };

    const frame = (nowMs: number) => {
      if (!cat || !view) return;
      const dt = Math.min(0.05, (nowMs - last) / 1000);
      last = nowMs;
      const t = nowMs / 1000;
      const { w, h } = view;
      ctx.clearRect(0, 0, w, h);

      const lim = look.limitingMag;

      // sky: vertical gradient zenith → horizon, faded in with daylight (night keeps the page's own background)
      if (look.daylight > 0) {
        ctx.globalAlpha = look.daylight;
        const sg = ctx.createLinearGradient(0, Math.min(zenithY, 0), 0, horizonY);
        sg.addColorStop(0, look.zenith);
        sg.addColorStop(1, look.horizon);
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, w, h);
        // warm glow around the Sun (or on the horizon beneath it at dawn / dusk)
        if (look.glowStrength > 0) {
          const R = Math.max(w, h) * 0.8;
          const g = ctx.createRadialGradient(glowAt.x, glowAt.y, 0, glowAt.x, glowAt.y, R);
          g.addColorStop(0, `rgba(${look.glow},${look.glowStrength})`);
          g.addColorStop(0.35, `rgba(${look.glow},${look.glowStrength * 0.35})`);
          g.addColorStop(1, `rgba(${look.glow},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        }
        // soft shade behind the headline so text stays readable on a bright sky
        const shade = clamp01((sunAlt + 6) / 12) * 0.45;
        if (shade > 0) {
          const sh = ctx.createRadialGradient(w * 0.18, h * 0.12, 0, w * 0.18, h * 0.12, Math.max(w, h) * 0.55);
          sh.addColorStop(0, `rgba(5,10,20,${shade})`);
          sh.addColorStop(1, 'rgba(5,10,20,0)');
          ctx.fillStyle = sh;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.globalAlpha = 1;
      }

      // Milky Way (only in a properly dark sky)
      const mwFade = clamp01((lim - 4) / 1.5);
      if (mwFade > 0) {
        ctx.globalAlpha = mwFade;
        ['rgba(200,210,255,0.022)', 'rgba(200,210,255,0.03)', 'rgba(210,220,255,0.04)'].forEach((c, i) => {
          ctx.fillStyle = c;
          ctx.fill(mwPaths[i], 'evenodd');
        });
        ctx.globalAlpha = 1;
      }

      // constellation figures fade out as the sky brightens
      const lineFade = clamp01((lim - 2.5) / 2);
      if (lineFade > 0) {
        ctx.strokeStyle = `rgba(125,211,252,${0.13 * lineFade})`;
        ctx.lineWidth = 0.7;
        ctx.stroke(linesPath);
      }

      // stars
      const STARS = cat.STARS;
      for (let i = 0; i < STARS.length; i++) {
        if (!sVisible[i]) continue;
        const mag = STARS[i][2];
        const vis = visibility(mag, lim);
        if (vis <= 0) continue;
        const base = Math.min(1, Math.max(0.18, 1.05 - 0.17 * mag)) * vis;
        const tw = reduced || mag > 3.2 ? 1 : 0.78 + 0.22 * Math.sin(t * (1.2 + (i % 7) * 0.35) + twinkle[i % twinkle.length]);
        const r = Math.max(0.45, 2.3 - 0.4 * mag);
        const col = starColor(STARS[i][3]);
        ctx.fillStyle = `rgba(${col},${base * tw})`;
        ctx.beginPath();
        ctx.arc(sx[i], sy[i], r, 0, Math.PI * 2);
        ctx.fill();
        if (mag < 1.2) {
          const g = ctx.createRadialGradient(sx[i], sy[i], 0, sx[i], sy[i], r * 6);
          g.addColorStop(0, `rgba(${col},${0.3 * tw})`);
          g.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(sx[i], sy[i], r * 6, 0, Math.PI * 2);
          ctx.fill();
        }
        const name = STARS[i][4];
        if (name && mag < 1.6) {
          ctx.fillStyle = `rgba(148,163,184,${0.5 * vis})`;
          ctx.font = '10px var(--font-inter), system-ui, sans-serif';
          ctx.fillText(name, sx[i] + r + 5, sy[i] + 3);
        }
      }

      // planets — shown as they would look; in daylight only a faint marker so their position is still known
      for (const p of planets) {
        const vis = visibility(p.mag, lim);
        const a = Math.max(vis, 0.28);
        ctx.globalAlpha = a;
        if (vis > 0.2) {
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 5);
          g.addColorStop(0, `${p.color}aa`);
          g.addColorStop(1, `${p.color}00`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(226,232,240,0.85)';
        ctx.font = '600 11px var(--font-inter), system-ui, sans-serif';
        ctx.fillText(p.name, p.x + Math.max(p.r, 4) + 6, p.y + 4);
        ctx.globalAlpha = 1;
      }

      // the Sun (disc enlarged for legibility, like the Moon), with glare
      if (sunScreen) {
        const { x, y } = sunScreen;
        const low = clamp01(1 - sunAlt / 12); // 1 near the horizon → redder, softer
        const core = low > 0.5 ? '255,170,90' : '255,244,214';
        const R = Math.max(w, h) * (0.22 - 0.08 * low);
        const glare = ctx.createRadialGradient(x, y, 0, x, y, R);
        glare.addColorStop(0, `rgba(255,250,235,${0.85 - 0.3 * low})`);
        glare.addColorStop(0.08, `rgba(${core},${0.45 - 0.1 * low})`);
        glare.addColorStop(0.3, `rgba(${core},0.12)`);
        glare.addColorStop(1, `rgba(${core},0)`);
        ctx.fillStyle = glare;
        ctx.beginPath();
        ctx.arc(x, y, R, 0, Math.PI * 2);
        ctx.fill();
        const r = 17;
        const disc = ctx.createRadialGradient(x, y, 0, x, y, r);
        disc.addColorStop(0, '#fffef8');
        disc.addColorStop(0.75, low > 0.5 ? '#ffd9a0' : '#fff6dc');
        disc.addColorStop(1, low > 0.5 ? 'rgba(255,170,90,0.85)' : 'rgba(255,240,200,0.9)');
        ctx.fillStyle = disc;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(15,23,42,0.75)';
        ctx.font = '600 11px var(--font-inter), system-ui, sans-serif';
        ctx.fillText('Sun', x + r + 7, y + 4);
      }

      // meteors (decorative), above the horizon only
      const meteorFade = clamp01((lim - 3.5) / 1.5);
      if (!reduced && meteorFade > 0) {
        if (nowMs >= nextMeteor) {
          const burst = Math.random() < 0.22 ? 2 + Math.floor(Math.random() * 2) : 1;
          for (let i = 0; i < burst; i++) spawnMeteor();
          nextMeteor = nowMs + 700 + Math.random() * 2600;
        }
        for (let i = meteors.length - 1; i >= 0; i--) {
          const m = meteors[i];
          m.age += dt;
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          if (m.age >= m.life) {
            meteors.splice(i, 1);
            continue;
          }
          const alpha = Math.sin(Math.PI * Math.min(1, m.age / m.life)) ** 0.8 * meteorFade;
          const sp = Math.hypot(m.vx, m.vy);
          const tx = m.x - (m.vx / sp) * m.len;
          const ty = m.y - (m.vy / sp) * m.len;
          const grad = ctx.createLinearGradient(m.x, m.y, tx, ty);
          grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
          grad.addColorStop(0.25, `rgba(204,251,241,${alpha * 0.6})`);
          grad.addColorStop(1, 'rgba(45,212,191,0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = m.width;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }
      }

      // ground (hides everything below the horizon) + horizon line + compass
      const gg = ctx.createLinearGradient(0, h * 0.85, 0, h);
      const d = clamp01((sunAlt + 6) / 12); // landscape lightens a little in daylight
      gg.addColorStop(0, `rgba(${Math.round(3 + 9 * d)},${Math.round(7 + 18 * d)},${Math.round(14 + 16 * d)},0.97)`);
      gg.addColorStop(1, `rgba(${Math.round(2 + 4 * d)},${Math.round(4 + 8 * d)},${Math.round(9 + 8 * d)},1)`);
      ctx.fillStyle = gg;
      ctx.fill(groundPath);
      ctx.strokeStyle = 'rgba(94,234,212,0.18)';
      ctx.lineWidth = 1;
      ctx.stroke(horizonPath);
      ctx.font = '600 10px var(--font-mono), ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (const c of compass) {
        ctx.fillStyle = 'rgba(94,234,212,0.45)';
        ctx.fillText(c.t, c.x, c.y - 7);
      }
      ctx.textAlign = 'start';

      if (!reduced) raf = requestAnimationFrame(frame);
    };

    (async () => {
      cat = await import('@/lib/sky/catalog');
      if (cancelled) return;
      resize();
      recomputeHorizontal();
      if (!reduced) raf = requestAnimationFrame(frame);
      else frame(performance.now());
    })();
    const iv = setInterval(recomputeHorizontal, RECOMPUTE_MS);
    window.addEventListener('resize', resize);
    return () => {
      cancelled = true;
      clearInterval(iv);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [observer]);

  async function enablePrecise() {
    setLocating(true);
    setLocError(null);
    try {
      setObserver(await requestPreciseObserver());
    } catch (e) {
      setLocError((e as Error).message);
    } finally {
      setLocating(false);
    }
  }

  const fmtTime = (d?: Date) => (d ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '');
  const upPlanets = bodies?.planets.filter((p) => p.alt > 0).map((p) => p.name) ?? [];
  const sunAlt = bodies?.sun.alt ?? -90;
  const moon = bodies?.moon;

  return (
    <>
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 h-full w-full" role="img" aria-label="Sky now" />

      {moon && moonPos && (
        <div
          className="pointer-events-none fixed z-0 -translate-x-1/2 -translate-y-1/2"
          style={{
            left: moonPos.x,
            top: moonPos.y,
            width: moonPos.size,
            // in daylight the unlit part of the Moon is invisible against blue sky
            mixBlendMode: sunAlt > -6 ? 'screen' : undefined,
            opacity: 1 - 0.25 * Math.max(0, Math.min(1, (sunAlt + 6) / 12)),
          }}
          aria-label={`The Moon, ${moon.name}, ${Math.round(moon.illumination * 100)}% illuminated, ${Math.round(moon.alt)}° above the horizon`}
        >
          <div style={{ transform: `rotate(${moonPos.rot}deg)` }}>
            <Moon showCaption={false} phaseDeg={moon.phaseDeg} illumination={moon.illumination} />
          </div>
        </div>
      )}

      {observer && bodies && (
        <aside className="fixed right-3 top-3 z-30 hidden max-w-[270px] rounded-lg border border-white/10 bg-ink-950/70 px-3 py-2.5 text-[11px] leading-relaxed text-slate-400 backdrop-blur-md sm:block" aria-label="Live sky details">
          <p className="flex items-center gap-1.5 font-semibold text-slate-200">
            <Telescope className="h-3.5 w-3.5 text-brand-300" /> Live sky · {fmtTime(now ?? undefined)}
          </p>
          <p className="mt-0.5 flex items-center gap-1">
            <MapPin className="mt-0.5 h-3 w-3 shrink-0 self-start" />
            <span>
              {observer.label}
              {observer.source !== 'gps' ? ' (approx. from time zone)' : ''} · facing {compassName(facing ?? (observer.lat >= 0 ? 180 : 0))}
            </span>
          </p>
          <p>
            {upPlanets.length ? `Planets up: ${upPlanets.join(', ')}` : 'No bright planets above the horizon'}
            {upPlanets.length > 0 && sunAlt > 0 ? ' (faint markers — hidden by daylight)' : ''}
          </p>
          {moon && (
            <p>
              Moon: {moon.name}, {Math.round(moon.illumination * 100)}% ·{' '}
              {moon.alt > 0 ? `${Math.round(moon.alt)}° up, ${compassName(moon.az)}${moonPos ? '' : ' (out of view)'}` : moon.rise ? `rises ${fmtTime(moon.rise)}` : 'below horizon'}
            </p>
          )}
          {bodies && (
            <p>
              Sun: {sunAlt > 0 ? `${Math.round(sunAlt)}° up, ${compassName(bodies.sun.az)}` : 'below horizon'}
              {sunAlt > 0 ? (bodies.sun.set ? ` · sets ${fmtTime(bodies.sun.set)}` : '') : bodies.sun.rise ? ` · rises ${fmtTime(bodies.sun.rise)}` : ''}
            </p>
          )}
          <p className="text-amber-300/80">{PHASE_LABEL[skyPhase(sunAlt)]}</p>
          <div className="mt-1.5 flex items-center gap-2">
            {observer.source === 'gps' ? (
              <button
                className="text-brand-300 hover:text-brand-200"
                onClick={() => {
                  forgetPreciseObserver();
                  setObserver(approximateObserver());
                }}
              >
                Forget precise location
              </button>
            ) : (
              <button className="inline-flex items-center gap-1 text-brand-300 hover:text-brand-200 disabled:opacity-60" onClick={enablePrecise} disabled={locating}>
                {locating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Crosshair className="h-3 w-3" />} Use precise location
              </button>
            )}
          </div>
          {locError && <p className="mt-1 text-rose-300">{locError}</p>}
          <p className="mt-1 text-[10px] text-slate-500">Computed in your browser — location is never sent anywhere.</p>
        </aside>
      )}
    </>
  );
}
