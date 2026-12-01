'use client';

import { geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { useEffect, useMemo, useRef } from 'react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import landTopo from 'world-atlas/land-110m.json';

/** Degrees of longitude per second — one full turn every 2 minutes. */
const SPIN_DEG_PER_SEC = 3;
const TILT = -18;

const land = feature(
  landTopo as unknown as Topology<{ land: GeometryCollection }>,
  (landTopo as unknown as Topology<{ land: GeometryCollection }>).objects.land,
);
const graticule = geoGraticule10();

/**
 * Opaque, slowly rotating Earth (Natural Earth 110m land) rendered as SVG inside the network scene.
 * Paths are updated via refs on an animation frame so React does not re-render each tick.
 */
export default function Globe({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const landRef = useRef<SVGPathElement>(null);
  const gridRef = useRef<SVGPathElement>(null);

  const projection = useMemo(() => geoOrthographic().scale(r).translate([cx, cy]).clipAngle(90).precision(0.6), [cx, cy, r]);

  useEffect(() => {
    const path = geoPath(projection);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    // Start with Africa / Europe / Asia facing the viewer.
    const base = -20;
    let raf = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      // ~30 fps is plenty for a slow spin and keeps the main thread free.
      if (now - lastDraw >= 33) {
        lastDraw = now;
        const lon = base + (reduced ? 0 : ((now - start) / 1000) * SPIN_DEG_PER_SEC);
        projection.rotate([lon, TILT]);
        landRef.current?.setAttribute('d', path(land) ?? '');
        gridRef.current?.setAttribute('d', path(graticule) ?? '');
      }
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    draw(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [projection]);

  return (
    <g aria-hidden>
      <defs>
        <radialGradient id="earth-atmo" cx="50%" cy="50%" r="50%">
          <stop offset="0.82" stopColor="#5eead4" stopOpacity="0" />
          <stop offset="0.9" stopColor="#5eead4" stopOpacity=".28" />
          <stop offset="0.95" stopColor="#38bdf8" stopOpacity=".12" />
          <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="earth-ocean" cx="38%" cy="34%" r="75%">
          <stop offset="0" stopColor="#13507a" />
          <stop offset=".45" stopColor="#0b3557" />
          <stop offset="1" stopColor="#051a30" />
        </radialGradient>
        <linearGradient id="earth-land" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3fb58f" />
          <stop offset=".5" stopColor="#2a8f6f" />
          <stop offset="1" stopColor="#1d6b55" />
        </linearGradient>
        {/* night side: sun from the upper-left */}
        <linearGradient id="earth-night" x1="0.15" y1="0.1" x2="1" y2="0.85">
          <stop offset="0.45" stopColor="#020617" stopOpacity="0" />
          <stop offset="0.75" stopColor="#020617" stopOpacity=".45" />
          <stop offset="1" stopColor="#020617" stopOpacity=".8" />
        </linearGradient>
        <radialGradient id="earth-spec" cx="34%" cy="30%" r="35%">
          <stop offset="0" stopColor="#e0f2fe" stopOpacity=".28" />
          <stop offset="1" stopColor="#e0f2fe" stopOpacity="0" />
        </radialGradient>
        <clipPath id="earth-clip">
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>
      </defs>

      {/* atmosphere halo */}
      <circle cx={cx} cy={cy} r={r * 1.14} fill="url(#earth-atmo)" />
      {/* opaque ocean body — hides stars behind the planet */}
      <circle cx={cx} cy={cy} r={r} fill="url(#earth-ocean)" />
      <g clipPath="url(#earth-clip)">
        <path ref={gridRef} fill="none" stroke="#5eead4" strokeOpacity=".14" strokeWidth=".6" />
        <path ref={landRef} fill="url(#earth-land)" fillOpacity=".92" stroke="#99f6e4" strokeOpacity=".35" strokeWidth=".5" />
        <circle cx={cx} cy={cy} r={r} fill="url(#earth-night)" />
        <circle cx={cx} cy={cy} r={r} fill="url(#earth-spec)" />
      </g>
      {/* crisp limb */}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#5eead4" strokeOpacity=".45" strokeWidth="1" />
    </g>
  );
}
