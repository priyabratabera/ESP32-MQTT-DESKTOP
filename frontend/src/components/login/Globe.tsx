'use client';

import * as Astro from 'astronomy-engine';
import { geoCircle, geoDistance, geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { useEffect, useMemo, useState } from 'react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import landTopo from 'world-atlas/land-110m.json';
import { approximateObserver, OBSERVER_EVENT, type Observer } from '@/lib/sky/sky';
import RealSatellites from './RealSatellites';

/** The terminator moves 0.25° of longitude a minute, so refreshing every 30 s keeps it exact at this size. */
const REFRESH_MS = 30_000;

const land = feature(
  landTopo as unknown as Topology<{ land: GeometryCollection }>,
  (landTopo as unknown as Topology<{ land: GeometryCollection }>).objects.land,
);
const graticule = geoGraticule10();

/**
 * Night shading as nested caps around the anti-solar point: each one is a twilight boundary
 * (Sun at 0°, −6°, −12°, −18°), so the shade deepens from sunset to full night like the real Earth.
 */
const NIGHT_BANDS = [
  { radius: 90.8, opacity: 0.3 }, // sunset (with refraction): civil twilight starts
  { radius: 84, opacity: 0.25 }, // civil twilight ends
  { radius: 78, opacity: 0.25 }, // nautical twilight ends
  { radius: 72, opacity: 0.3 }, // astronomical night
];
const DAY_GLOW = [60, 40, 22];

/** Point on Earth where the Sun is directly overhead right now. [lon, lat] in degrees. */
function subsolarPoint(date: Date): [number, number] {
  const eq = Astro.Equator(Astro.Body.Sun, date, new Astro.Observer(0, 0, 0), true, true);
  const gast = Astro.SiderealTime(date); // Greenwich apparent sidereal time, hours
  let lon = (eq.ra - gast) * 15;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return [lon, eq.dec];
}

function sunAltitudeAt(lat: number, lon: number, date: Date) {
  const obs = new Astro.Observer(lat, lon, 0);
  const eq = Astro.Equator(Astro.Body.Sun, date, obs, true, true);
  return Astro.Horizon(date, obs, eq.ra, eq.dec, 'normal').altitude;
}

function phaseOf(alt: number) {
  if (alt > 0) return 'day';
  if (alt > -6) return 'twilight';
  if (alt > -12) return 'dusk';
  return 'night';
}

/**
 * The Earth as it is right now, seen from directly above the viewer's location (the same
 * location the live sky uses). The globe turns with the Earth, so it stays fixed on screen; the
 * day/night boundary and the sub-solar point are computed from the Sun's real position.
 */
export default function Globe({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const [observer, setObserver] = useState<Observer | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const sync = () => setObserver(approximateObserver());
    sync();
    setNow(new Date());
    setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const t = setInterval(() => setNow(new Date()), REFRESH_MS);
    window.addEventListener(OBSERVER_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      clearInterval(t);
      window.removeEventListener(OBSERVER_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Until the browser knows the location, show the viewer's longitude band from the time zone offset.
  const centre = useMemo<[number, number]>(() => (observer ? [observer.lon, observer.lat] : [0, 20]), [observer]);

  const shapes = useMemo(() => {
    const projection = geoOrthographic().scale(r).translate([cx, cy]).clipAngle(90).precision(0.5).rotate([-centre[0], -centre[1], 0]);
    const path = geoPath(projection);
    const base = { land: path(land) ?? '', grid: path(graticule) ?? '' };
    if (!now) return { ...base, night: [] as Array<{ d: string; opacity: number }>, glow: [] as Array<{ d: string; opacity: number }>, sun: null, sunAlt: null as number | null, sub: null as [number, number] | null };

    const sub = subsolarPoint(now);
    const anti: [number, number] = [sub[0] + 180, -sub[1]];
    const night = NIGHT_BANDS.map((b) => ({ d: path(geoCircle().center(anti).radius(b.radius)()) ?? '', opacity: b.opacity }));
    const glow = DAY_GLOW.map((radius) => ({ d: path(geoCircle().center(sub).radius(radius)()) ?? '', opacity: 0.045 }));
    const sunVisible = geoDistance(sub, centre) < Math.PI / 2 - 0.02;
    const sun = sunVisible ? projection(sub) : null;
    return { ...base, night, glow, sun, sub, sunAlt: observer ? sunAltitudeAt(observer.lat, observer.lon, now) : null };
    // centre is derived from observer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cx, cy, r, now, observer]);

  const place = observer ? (observer.source === 'gps' ? 'You' : observer.label) : '';
  const phase = shapes.sunAlt !== null ? phaseOf(shapes.sunAlt) : null;
  const time = now?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <g>
      <title>
        {observer && now
          ? `Earth now (${time}) seen from above ${observer.source === 'gps' ? 'your location' : observer.label}: it is ${phase} there.`
          : 'Earth'}
      </title>
      <defs>
        <radialGradient id="earth-atmo" cx="50%" cy="50%" r="50%">
          <stop offset="0.82" stopColor="#5eead4" stopOpacity="0" />
          <stop offset="0.9" stopColor="#5eead4" stopOpacity=".28" />
          <stop offset="0.95" stopColor="#38bdf8" stopOpacity=".12" />
          <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="earth-ocean" cx="50%" cy="50%" r="60%">
          <stop offset="0" stopColor="#13507a" />
          <stop offset=".6" stopColor="#0b3557" />
          <stop offset="1" stopColor="#051a30" />
        </radialGradient>
        <linearGradient id="earth-land" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3fb58f" />
          <stop offset=".5" stopColor="#2a8f6f" />
          <stop offset="1" stopColor="#1d6b55" />
        </linearGradient>
        <radialGradient id="earth-sun" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff7d6" />
          <stop offset=".35" stopColor="#fde68a" stopOpacity=".9" />
          <stop offset="1" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
        <clipPath id="earth-clip">
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>
      </defs>

      {/* atmosphere halo */}
      <circle cx={cx} cy={cy} r={r * 1.14} fill="url(#earth-atmo)" aria-hidden />
      {/* opaque ocean body — hides stars behind the planet */}
      <circle cx={cx} cy={cy} r={r} fill="url(#earth-ocean)" aria-hidden />
      <g clipPath="url(#earth-clip)" aria-hidden>
        <path d={shapes.grid} fill="none" stroke="#5eead4" strokeOpacity=".14" strokeWidth=".6" />
        <path d={shapes.land} fill="url(#earth-land)" fillOpacity=".92" stroke="#99f6e4" strokeOpacity=".35" strokeWidth=".5" />
        {/* sunlit hemisphere: soft brightening around the sub-solar point */}
        {shapes.glow.map((g, i) => (
          <path key={`g${i}`} d={g.d} fill="#fef9c3" fillOpacity={g.opacity} />
        ))}
        {/* real day/night: sunset line, then civil, nautical and astronomical twilight */}
        {shapes.night.map((n, i) => (
          <path key={`n${i}`} d={n.d} fill="#020617" fillOpacity={n.opacity} />
        ))}
        {shapes.sun && (
          <g>
            <circle cx={shapes.sun[0]} cy={shapes.sun[1]} r={16} fill="url(#earth-sun)" opacity=".55" />
            <circle cx={shapes.sun[0]} cy={shapes.sun[1]} r={3.2} fill="#fff7d6" />
          </g>
        )}
      </g>
      {/* crisp limb */}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#5eead4" strokeOpacity=".45" strokeWidth="1" aria-hidden />

      {/* viewer's location — the globe is centred on it */}
      {observer && (
        <g aria-hidden>
          {!reduced && (
            <circle cx={cx} cy={cy} r={4} fill="none" stroke="#fda4af" strokeWidth="1.5">
              <animate attributeName="r" values="4;16" dur="2.4s" repeatCount="indefinite" />
              <animate attributeName="opacity" values=".9;0" dur="2.4s" repeatCount="indefinite" />
            </circle>
          )}
          <circle cx={cx} cy={cy} r={4.5} fill="#fb7185" stroke="#fff1f2" strokeWidth="1.5" />
          <g transform={`translate(${cx + 10} ${cy - 10})`}>
            <rect x={0} y={-11} width={Math.max(64, place.length * 6.2 + (phase ? phase.length * 5.6 + 22 : 12))} height={16} rx={4} fill="#020617" fillOpacity=".72" stroke="#fda4af" strokeOpacity=".35" />
            <text x={6} y={0.5} fontSize="9.5" fill="#ffe4e6" fontWeight="600">
              {place}
              {phase && (
                <tspan fill="#94a3b8" fontWeight="400">
                  {' · '}
                  {phase}
                </tspan>
              )}
            </text>
          </g>
        </g>
      )}
      {/* real satellites at their actual position and altitude (SGP4 from CelesTrak elements) */}
      {observer && <RealSatellites cx={cx} cy={cy} r={r} centre={centre} subsolar={shapes.sub} />}
    </g>
  );
}
