'use client';

import { geoDistance, geoOrthographic } from 'd3-geo';
import { useEffect, useMemo, useState } from 'react';
import { degreesLat, degreesLong, eciToGeodetic, gstime, propagate, twoline2satrec, type SatRec } from 'satellite.js';

const EARTH_KM = 6371;
const TICK_MS = 1000;
/** Orbit trail: from 30 min ago to 60 min ahead (about one LEO orbit), sampled every minute. */
const TRACK_PAST_MIN = 30;
const TRACK_AHEAD_MIN = 60;
const TRACK_REFRESH_MS = 60_000;
const HIGHLIGHT = 'ISS';

interface Tle { id: number; name: string; line1: string; line2: string }
interface Sat { id: number; name: string; rec: SatRec }
interface Fix { lon: number; lat: number; h: number; speed: number }

function locate(rec: SatRec, at: Date): Fix | null {
  const pv = propagate(rec, at);
  if (!pv || !pv.position || typeof pv.position === 'boolean') return null;
  const g = eciToGeodetic(pv.position, gstime(at));
  const v = pv.velocity && typeof pv.velocity !== 'boolean' ? Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) : 0;
  return { lon: degreesLong(g.longitude), lat: degreesLat(g.latitude), h: g.height, speed: v };
}

/** True when the satellite is inside Earth's shadow (cylindrical model), given the sub-solar point. */
function inShadow(f: Fix, sub: [number, number]) {
  const rad = Math.PI / 180;
  const unit = (lon: number, lat: number) => [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)];
  const s = unit(sub[0], sub[1]);
  const p = unit(f.lon, f.lat).map((c) => c * (EARTH_KM + f.h));
  const along = p[0] * s[0] + p[1] * s[1] + p[2] * s[2];
  if (along >= 0) return false;
  const perp = Math.hypot(p[0] - along * s[0], p[1] - along * s[1], p[2] - along * s[2]);
  return perp < EARTH_KM;
}

/**
 * Real satellites (ISS, Tiangong, Hubble, Earth-observation and weather satellites) drawn at their
 * actual position and altitude around the login globe, propagated live with SGP4 from CelesTrak TLEs.
 * Parts of an orbit behind the Earth are hidden; satellites in Earth's shadow are drawn dimmed.
 */
export default function RealSatellites({ cx, cy, r, centre, subsolar }: { cx: number; cy: number; r: number; centre: [number, number]; subsolar: [number, number] | null }) {
  const [sats, setSats] = useState<Sat[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [trackAt, setTrackAt] = useState(() => new Date());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/satellites')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { satellites: Tle[] }) => {
        if (!alive) return;
        setSats(data.satellites.map((t) => ({ id: t.id, name: t.name, rec: twoline2satrec(t.line1, t.line2) })));
      })
      .catch(() => alive && setFailed(true));
    const t = setInterval(() => setNow(new Date()), TICK_MS);
    const tr = setInterval(() => setTrackAt(new Date()), TRACK_REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(t);
      clearInterval(tr);
    };
  }, []);

  const projection = useMemo(
    () => geoOrthographic().scale(r).translate([cx, cy]).rotate([-centre[0], -centre[1], 0]),
    [cx, cy, r, centre],
  );

  /** Screen position of a point at altitude h, or null when the Earth hides it. */
  const toScreen = useMemo(
    () => (f: Fix): [number, number] | null => {
      const p = projection([f.lon, f.lat]);
      if (!p) return null;
      const k = 1 + f.h / EARTH_KM;
      const x = cx + (p[0] - cx) * k;
      const y = cy + (p[1] - cy) * k;
      const front = geoDistance([f.lon, f.lat], centre) < Math.PI / 2;
      if (!front && Math.hypot(x - cx, y - cy) < r) return null;
      return [x, y];
    },
    [projection, cx, cy, r, centre],
  );

  const tracks = useMemo(() => {
    return sats.map((s) => {
      const runs: string[] = [];
      let run: Array<[number, number]> = [];
      for (let m = -TRACK_PAST_MIN; m <= TRACK_AHEAD_MIN; m++) {
        const f = locate(s.rec, new Date(trackAt.getTime() + m * 60_000));
        const p = f && toScreen(f);
        if (p) run.push(p);
        else if (run.length) {
          if (run.length > 1) runs.push(run.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(''));
          run = [];
        }
      }
      if (run.length > 1) runs.push(run.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(''));
      return { id: s.id, d: runs.join(' ') };
    });
  }, [sats, trackAt, toScreen]);

  const fixes = sats.map((s) => {
    const f = locate(s.rec, now);
    return { s, f, p: f ? toScreen(f) : null, dark: f && subsolar ? inShadow(f, subsolar) : false };
  });

  if (failed || !sats.length) return null;

  return (
    <g>
      {tracks.map((t) => {
        const main = sats.find((s) => s.id === t.id)?.name === HIGHLIGHT;
        return (
          <path key={`t${t.id}`} d={t.d} fill="none" stroke={main ? '#fcd34d' : '#67e8f9'} strokeOpacity={main ? 0.75 : 0.4} strokeWidth={main ? 1.4 : 1} strokeDasharray={main ? '4 3' : '3 4'} aria-hidden />
        );
      })}
      {fixes.map(({ s, f, p, dark }) => {
        if (!f || !p) return null;
        const main = s.name === HIGHLIGHT;
        const colour = main ? '#fde68a' : '#a5f3fc';
        const left = p[0] < cx;
        const k = main ? 1.5 : 1.1;
        return (
          <g key={s.id} opacity={dark ? 0.75 : 1} style={{ cursor: 'help' }}>
            <title>
              {`${s.name} (live) · ${f.h.toFixed(0)} km up · ${(f.speed * 3600).toLocaleString(undefined, { maximumFractionDigits: 0 })} km/h · over ${Math.abs(f.lat).toFixed(1)}°${f.lat >= 0 ? 'N' : 'S'} ${Math.abs(f.lon).toFixed(1)}°${f.lon >= 0 ? 'E' : 'W'}${dark ? ' · in Earth’s shadow' : ' · sunlit'}`}
            </title>
            <circle cx={p[0]} cy={p[1]} r={12} fill="transparent" />
            <circle cx={p[0]} cy={p[1]} r={main ? 9 : 6.5} fill={colour} fillOpacity={main ? 0.22 : 0.14} />
            {/* satellite glyph: body + two solar panels */}
            <g transform={`translate(${p[0]} ${p[1]}) scale(${k}) rotate(-30)`}>
              <rect x={-7} y={-1.6} width={4.6} height={3.2} rx={0.4} fill="#60a5fa" stroke={colour} strokeWidth={0.5} />
              <rect x={2.4} y={-1.6} width={4.6} height={3.2} rx={0.4} fill="#60a5fa" stroke={colour} strokeWidth={0.5} />
              <line x1={-2.4} y1={0} x2={2.4} y2={0} stroke={colour} strokeWidth={0.6} />
              <rect x={-1.8} y={-1.8} width={3.6} height={3.6} rx={0.6} fill={colour} />
            </g>
            <text
              x={p[0] + (left ? -11 : 11)}
              y={p[1] - 6}
              textAnchor={left ? 'end' : 'start'}
              fontSize={main ? 11 : 9.5}
              fontWeight={600}
              fill={colour}
              style={{ paintOrder: 'stroke' }}
              stroke="#020617"
              strokeWidth="3"
              strokeOpacity=".85"
            >
              {s.name}
            </text>
          </g>
        );
      })}
      <text x={cx} y={cy + r + 24} textAnchor="middle" fontSize="9.5" fill="#94a3b8" style={{ paintOrder: 'stroke' }} stroke="#020617" strokeWidth="3" strokeOpacity=".8">
        <tspan fill="#fde68a">◆</tspan> {fixes.filter((x) => x.p).length} real satellites, live positions · orbit data CelesTrak
      </text>
    </g>
  );
}
