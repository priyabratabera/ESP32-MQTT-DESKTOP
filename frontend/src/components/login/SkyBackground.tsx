'use client';

import { useEffect, useRef } from 'react';

interface Star {
  x: number;
  y: number;
  r: number;
  a: number;
  speed: number;
  phase: number;
  color: string;
  bright: boolean;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  width: number;
  age: number;
  life: number;
}

const STAR_COLORS = ['255,255,255', '255,255,255', '255,255,255', '214,228,255', '255,236,210', '200,245,240'];

/** Radiant direction of the shower: meteors travel down and to the left. */
const SHOWER_ANGLE = Math.PI * 0.79;

export default function SkyBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let stars: Star[] = [];
    const meteors: Meteor[] = [];
    let nextMeteorAt = performance.now() + 800;
    let raf = 0;
    let last = performance.now();

    const seedStars = () => {
      const count = Math.min(900, Math.round((w * h) / 1700));
      stars = Array.from({ length: count }, () => {
        const bright = Math.random() < 0.035;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: bright ? 1.1 + Math.random() * 0.8 : 0.3 + Math.random() * 0.8,
          a: bright ? 0.85 : 0.25 + Math.random() * 0.55,
          speed: 0.6 + Math.random() * 2.2,
          phase: Math.random() * Math.PI * 2,
          color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
          bright,
        };
      });
    };

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedStars();
      if (reduced) drawStars(0);
    };

    const drawStars = (t: number) => {
      for (const s of stars) {
        const tw = reduced ? 1 : 0.6 + 0.4 * Math.sin(t * s.speed + s.phase);
        const alpha = s.a * tw;
        ctx.fillStyle = `rgba(${s.color},${alpha})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
        if (s.bright) {
          // soft halo + diffraction spikes on the brightest stars
          const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 6);
          g.addColorStop(0, `rgba(${s.color},${alpha * 0.35})`);
          g.addColorStop(1, `rgba(${s.color},0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r * 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = `rgba(${s.color},${alpha * 0.35})`;
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(s.x - s.r * 7, s.y);
          ctx.lineTo(s.x + s.r * 7, s.y);
          ctx.moveTo(s.x, s.y - s.r * 7);
          ctx.lineTo(s.x, s.y + s.r * 7);
          ctx.stroke();
        }
      }
    };

    const spawnMeteor = () => {
      const angle = SHOWER_ANGLE + (Math.random() - 0.5) * 0.12;
      const speed = 650 + Math.random() * 750;
      meteors.push({
        x: w * (0.15 + Math.random() * 1.0),
        y: -40 + Math.random() * h * 0.45,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 90 + Math.random() * 200,
        width: 1 + Math.random() * 1.4,
        age: 0,
        life: 0.55 + Math.random() * 0.75,
      });
    };

    const drawMeteor = (m: Meteor) => {
      const p = m.age / m.life;
      const alpha = Math.sin(Math.PI * Math.min(1, p)) ** 0.8;
      const speed = Math.hypot(m.vx, m.vy);
      const tx = m.x - (m.vx / speed) * m.len;
      const ty = m.y - (m.vy / speed) * m.len;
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
      const head = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, 6 * m.width);
      head.addColorStop(0, `rgba(255,255,255,${alpha * 0.9})`);
      head.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = head;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 6 * m.width, 0, Math.PI * 2);
      ctx.fill();
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      drawStars(now / 1000);

      if (now >= nextMeteorAt) {
        const burst = Math.random() < 0.22 ? 2 + Math.floor(Math.random() * 2) : 1;
        for (let i = 0; i < burst; i++) spawnMeteor();
        nextMeteorAt = now + 500 + Math.random() * 2200;
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.age += dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.age >= m.life) meteors.splice(i, 1);
        else drawMeteor(m);
      }
      raf = requestAnimationFrame(frame);
    };

    resize();
    window.addEventListener('resize', resize);
    if (!reduced) raf = requestAnimationFrame(frame);
    return () => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={ref} className="pointer-events-none fixed inset-0 h-full w-full" aria-hidden />;
}
