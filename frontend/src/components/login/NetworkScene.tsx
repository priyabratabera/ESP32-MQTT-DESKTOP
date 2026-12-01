'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Globe from './Globe';

/* ------------------------------------------------------------------ */
/*  Scene model                                                        */
/* ------------------------------------------------------------------ */

type NodeKind = 'satellite' | 'station' | 'server' | 'laptop' | 'esp32';
type SensorKind = 'temp' | 'humidity' | 'air' | 'power';

interface SceneNode {
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  label: string;
  role: string;
  sensor?: SensorKind;
  scale?: number;
}

interface SceneLink {
  id: string;
  from: string;
  to: string;
  d: string;
  color: string;
  speed: number;
  dashed?: boolean;
  label?: string;
}

/** Scene palette — teal primary, gold for satellite links. */
const C = {
  teal: '#2dd4bf',
  tealSoft: '#5eead4',
  gold: '#e9c46a',
  green: '#34d399',
  slate: '#64748b',
};

const W = 900;
const H = 700;

const NODES: SceneNode[] = [
  { id: 'sat1', kind: 'satellite', x: 215, y: 175, label: 'SAT-03', role: 'LEO uplink satellite', scale: 0.62 },
  { id: 'sat', kind: 'satellite', x: 455, y: 108, label: 'LEO Relay SAT-07', role: 'Constellation relay hub' },
  { id: 'sat2', kind: 'satellite', x: 700, y: 172, label: 'SAT-11', role: 'LEO downlink satellite', scale: 0.62 },
  { id: 'gw', kind: 'station', x: 190, y: 352, label: 'Edge Gateway', role: 'Ground station · LoRa/Wi-Fi bridge' },
  { id: 'srv', kind: 'server', x: 735, y: 340, label: 'SensorOps Cloud', role: 'NestJS API · PostgreSQL' },
  { id: 'lap', kind: 'laptop', x: 700, y: 590, label: 'Operator Console', role: 'Next.js dashboard' },
  { id: 'e1', kind: 'esp32', x: 92, y: 540, label: 'ESP32-NODE-1', role: 'Climate sensor node', sensor: 'temp' },
  { id: 'e2', kind: 'esp32', x: 222, y: 618, label: 'ESP32-NODE-2', role: 'Air-quality sensor node', sensor: 'air' },
  { id: 'e3', kind: 'esp32', x: 372, y: 600, label: 'ESP32-NODE-3', role: 'Humidity sensor node', sensor: 'humidity' },
  { id: 'e4', kind: 'esp32', x: 500, y: 655, label: 'ESP32-NODE-4', role: 'Power meter node', sensor: 'power' },
];

const NODE_BY_ID = Object.fromEntries(NODES.map((n) => [n.id, n]));

const LINKS: SceneLink[] = [
  { id: 'l-e1', from: 'e1', to: 'gw', d: 'M92 520 C 100 440, 150 410, 182 385', color: C.teal, speed: 2.4, label: 'Wi-Fi' },
  { id: 'l-e2', from: 'e2', to: 'gw', d: 'M222 598 C 230 500, 205 440, 192 392', color: C.teal, speed: 2.8, label: 'Wi-Fi' },
  { id: 'l-e3', from: 'e3', to: 'gw', d: 'M372 580 C 340 480, 260 420, 210 382', color: C.teal, speed: 3.1, label: 'Wi-Fi' },
  { id: 'l-e4', from: 'e4', to: 'srv', d: 'M520 640 C 600 600, 660 470, 712 410', color: C.tealSoft, speed: 3.6, dashed: true, label: 'Wi-Fi / MQTT' },
  { id: 'l-up', from: 'gw', to: 'sat1', d: 'M196 314 C 180 270, 190 232, 208 204', color: C.gold, speed: 2.2, label: 'Uplink' },
  { id: 'l-isl1', from: 'sat1', to: 'sat', d: 'M262 158 C 320 122, 370 110, 408 108', color: C.gold, speed: 2.6, dashed: true, label: 'Laser crosslink' },
  { id: 'l-isl2', from: 'sat', to: 'sat2', d: 'M502 108 C 560 110, 615 130, 652 155', color: C.gold, speed: 2.6, dashed: true, label: 'Laser crosslink' },
  { id: 'l-down', from: 'sat2', to: 'srv', d: 'M708 204 C 724 226, 734 246, 736 266', color: C.gold, speed: 2.0, label: 'Downlink' },
  { id: 'l-fiber', from: 'gw', to: 'srv', d: 'M232 360 C 380 430, 560 430, 690 360', color: C.slate, speed: 4.2, dashed: true, label: 'Fiber failover' },
  { id: 'l-ui', from: 'srv', to: 'lap', d: 'M735 420 C 760 480, 740 520, 712 545', color: C.green, speed: 1.8, label: 'HTTPS' },
];

/* deterministic starfield */
const STARS = Array.from({ length: 90 }, (_, i) => {
  const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  // rounded so server- and client-rendered markup match exactly
  const q = (n: number) => Math.round(n * 100) / 100;
  return { x: q(r(1) * W), y: q(r(2) * H * 0.75), s: q(r(3) * 1.3 + 0.3), d: q(r(4) * 4) };
});

/* ------------------------------------------------------------------ */
/*  Node details — derived from the topology itself, no invented data  */
/* ------------------------------------------------------------------ */

function linksOf(id: string): Array<[string, string]> {
  return LINKS.filter((l) => l.from === id || l.to === id).map((l) => {
    const other = NODE_BY_ID[l.from === id ? l.to : l.from];
    const dir = l.from === id ? '→' : '←';
    return [`${dir} ${other.label}`, l.label ?? 'Telemetry'];
  });
}

/* ------------------------------------------------------------------ */
/*  Node artwork                                                       */
/* ------------------------------------------------------------------ */

function Satellite({ scale = 1 }: { scale?: number }) {
  const panel = (x: number) => (
    <g transform={`translate(${x},-14)`}>
      <rect width="74" height="28" rx="2" fill="url(#g-panel)" stroke="#93c5fd" strokeOpacity=".45" strokeWidth=".8" />
      {[1, 2, 3, 4, 5].map((i) => (
        <line key={i} x1={i * 12.3} y1="0" x2={i * 12.3} y2="28" stroke="#172554" strokeWidth=".8" />
      ))}
      <line x1="0" y1="14" x2="74" y2="14" stroke="#172554" strokeWidth=".8" />
    </g>
  );
  return (
    <g transform={`scale(${scale})`}>
      <line x1="-32" y1="0" x2="-20" y2="0" stroke="#94a3b8" strokeWidth="2" />
      <line x1="20" y1="0" x2="32" y2="0" stroke="#94a3b8" strokeWidth="2" />
      {panel(-106)}
      {panel(32)}
      <rect x="-20" y="-24" width="40" height="48" rx="5" fill="url(#g-gold)" stroke="#fcd34d" strokeOpacity=".4" />
      <rect x="-14" y="-17" width="28" height="6" rx="1.5" fill="#78350f" opacity=".45" />
      <rect x="-14" y="-6" width="28" height="6" rx="1.5" fill="#78350f" opacity=".35" />
      <path d="M-14 24 Q 0 46 14 24 Z" fill="#cbd5e1" stroke="#64748b" />
      <line x1="0" y1="30" x2="0" y2="42" stroke="#e2e8f0" strokeWidth="1.5" />
      <circle cx="0" cy="43" r="2.2" fill="#f8fafc" />
      <line x1="10" y1="-24" x2="16" y2="-38" stroke="#cbd5e1" strokeWidth="1.2" />
      <circle cx="16" cy="-39" r="2.4" fill="#f43f5e" className="anim-blink" />
    </g>
  );
}

function GroundStation() {
  return (
    <g>
      <g className="anim-ring" style={{ transformOrigin: '0px -30px' }}>
        <circle cx="0" cy="-30" r="22" fill="none" stroke={C.gold} strokeOpacity=".6" />
      </g>
      <path d="M-14 48 L0 10 L14 48 Z" fill="#1e293b" stroke="#475569" />
      <line x1="-9" y1="34" x2="9" y2="34" stroke="#475569" />
      <line x1="-5" y1="22" x2="5" y2="22" stroke="#475569" />
      <rect x="-24" y="46" width="48" height="8" rx="2" fill="#334155" />
      <g transform="rotate(-28 0 -6)">
        <path d="M-30 -14 Q 0 22 30 -14 Z" fill="url(#g-dish)" stroke="#cbd5e1" strokeOpacity=".7" />
        <line x1="0" y1="2" x2="0" y2="-26" stroke="#e2e8f0" strokeWidth="1.5" />
        <circle cx="0" cy="-28" r="3" fill={C.gold} />
      </g>
      <circle cx="0" cy="6" r="4" fill="#475569" />
      <circle cx="18" cy="40" r="2" fill="#34d399" className="anim-blink" />
    </g>
  );
}

function ServerRack() {
  return (
    <g>
      <rect x="-48" y="-72" width="96" height="150" rx="8" fill="url(#g-rack)" stroke="#334155" />
      <rect x="-48" y="-72" width="96" height="14" rx="8" fill="#1e293b" />
      <text x="0" y="-62" textAnchor="middle" fontSize="7" fill={C.tealSoft} fontFamily="var(--font-mono)" letterSpacing="1">
        CLUSTER-01
      </text>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g key={i} transform={`translate(-40, ${-52 + i * 21})`}>
          <rect width="80" height="16" rx="2.5" fill="#0b1324" stroke="#1e293b" />
          {[0, 1, 2, 3, 4, 5, 6].map((k) => (
            <rect key={k} x={6 + k * 5} y="5" width="2.5" height="6" rx="1" fill="#134e4a" />
          ))}
          <circle cx="58" cy="8" r="2" fill="#34d399" className="anim-blink" style={{ animationDelay: `${i * 0.27}s` }} />
          <circle cx="66" cy="8" r="2" fill={C.teal} className="anim-blink" style={{ animationDelay: `${i * 0.41 + 0.2}s`, animationDuration: '0.9s' }} />
          <circle cx="74" cy="8" r="2" fill={i === 3 ? '#fbbf24' : '#334155'} />
        </g>
      ))}
      <ellipse cx="0" cy="84" rx="58" ry="6" fill={C.teal} opacity=".12" />
    </g>
  );
}

function Laptop() {
  return (
    <g>
      <rect x="-70" y="-58" width="140" height="88" rx="6" fill="#0f172a" stroke="#475569" />
      <rect x="-63" y="-51" width="126" height="74" rx="2" fill="#020617" />
      <rect x="-63" y="-51" width="20" height="74" fill="#0b1324" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x="-59" y={-45 + i * 9} width="12" height="3" rx="1" fill={i === 0 ? C.teal : '#1e293b'} />
      ))}
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${-38 + i * 33}, -45)`}>
          <rect width="29" height="14" rx="2" fill="#0f1b30" />
          <rect x="3" y="3" width="12" height="2" rx="1" fill="#475569" />
          <rect x="3" y="8" width={8 + i * 5} height="3" rx="1" fill={[C.teal, C.gold, C.green][i]} />
        </g>
      ))}
      <rect x="-38" y="-27" width="95" height="44" rx="2" fill="#0f1b30" />
      <polyline
        points="-34,8 -24,2 -14,6 -4,-6 6,-2 16,-14 26,-8 36,-18 46,-10 53,-16"
        fill="none"
        stroke={C.teal}
        strokeWidth="1.6"
        strokeDasharray="160"
        className="anim-dash"
        style={{ animationDuration: '6s' }}
      />
      <polyline points="-34,12 -20,10 -6,4 8,8 22,0 36,4 53,-2" fill="none" stroke={C.gold} strokeWidth="1.2" opacity=".7" />
      <path d="M-84 30 L84 30 L76 42 L-76 42 Z" fill="#334155" stroke="#475569" />
      <rect x="-14" y="31" width="28" height="3" rx="1.5" fill="#1e293b" />
    </g>
  );
}

function SensorGlyph({ kind }: { kind: SensorKind }) {
  switch (kind) {
    case 'temp':
      return <path d="M-1.5 -6 v7.5 a3.5 3.5 0 1 0 3 0 v-7.5 a1.5 1.5 0 0 0 -3 0z" fill="none" stroke="#fb923c" strokeWidth="1.4" />;
    case 'humidity':
      return <path d="M0 -7 C 4 -2, 5 1, 5 3 a5 5 0 0 1 -10 0 c0 -2 1 -5 5 -10z" fill="none" stroke="#60a5fa" strokeWidth="1.4" />;
    case 'air':
      return <path d="M-6 -3 h8 a2.5 2.5 0 1 0 -2.5 -2.5 M-6 1 h11 a2.5 2.5 0 1 1 -2.5 2.5 M-6 5 h6" fill="none" stroke="#34d399" strokeWidth="1.4" strokeLinecap="round" />;
    case 'power':
      return <path d="M1 -7 L-4 1 H0 L-1 7 L4 -1 H0 Z" fill="#fbbf24" />;
  }
}

function Esp32({ sensor, delay }: { sensor: SensorKind; delay: number }) {
  return (
    <g>
      <g className="anim-ring" style={{ animationDelay: `${delay}s`, transformOrigin: '0px 0px' }}>
        <circle r="26" fill="none" stroke={C.teal} strokeOpacity=".5" />
      </g>
      {/* pins */}
      {Array.from({ length: 8 }).map((_, i) => (
        <g key={i}>
          <rect x={-26 + i * 7} y="-20" width="2.5" height="4" fill="#cbd5e1" opacity=".6" />
          <rect x={-26 + i * 7} y="16" width="2.5" height="4" fill="#cbd5e1" opacity=".6" />
        </g>
      ))}
      <rect x="-32" y="-17" width="64" height="34" rx="4" fill="url(#g-pcb)" stroke="#155e75" />
      <rect x="-24" y="-11" width="28" height="22" rx="2" fill="url(#g-shield)" stroke="#94a3b8" strokeOpacity=".6" />
      <text x="-10" y="2.5" textAnchor="middle" fontSize="5.5" fill="#334155" fontFamily="var(--font-mono)" fontWeight="700">
        ESP32
      </text>
      <path d="M8 -12 h16 v4 h-12 v4 h12 v4 h-12 v4 h12" fill="none" stroke="#fbbf24" strokeOpacity=".8" strokeWidth="1.2" />
      <circle cx="26" cy="11" r="1.8" fill="#34d399" className="anim-blink" style={{ animationDelay: `${delay}s` }} />
      {/* sensor badge */}
      <g transform="translate(0,-36)">
        <circle r="11" fill="#0b1324" stroke="#334155" />
        <SensorGlyph kind={sensor} />
      </g>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/*  Scene                                                              */
/* ------------------------------------------------------------------ */

export default function NetworkScene() {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const active = pinned ?? hover;

  const connected = useMemo(() => {
    if (!active) return null;
    const ids = new Set<string>([active]);
    const links = new Set<string>();
    for (const l of LINKS) {
      if (l.from === active || l.to === active) {
        links.add(l.id);
        ids.add(l.from);
        ids.add(l.to);
      }
    }
    return { ids, links };
  }, [active]);

  function onMove(e: React.MouseEvent) {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setTilt({ x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 });
  }

  const activeNode = active ? NODE_BY_ID[active] : null;

  return (
    <div
      ref={ref}
      className="relative mx-auto aspect-[9/7] select-none"
      style={{ width: 'min(100%, 900px, max(320px, calc((100vh - 400px) * 9 / 7)))' }}
      onMouseMove={onMove}
      onMouseLeave={() => {
        setTilt({ x: 0, y: 0 });
        setHover(null);
      }}
      onClick={() => setPinned(null)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full overflow-visible" role="img" aria-label="Animated diagram of ESP32 sensors sending data via an edge gateway and satellite to the cloud and an operator laptop">
        <defs>
          <linearGradient id="g-panel" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#1e3a8a" />
            <stop offset="1" stopColor="#2563eb" />
          </linearGradient>
          <linearGradient id="g-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fde68a" />
            <stop offset=".5" stopColor="#d97706" />
            <stop offset="1" stopColor="#92400e" />
          </linearGradient>
          <linearGradient id="g-dish" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f1f5f9" />
            <stop offset="1" stopColor="#64748b" />
          </linearGradient>
          <linearGradient id="g-rack" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#111c31" />
            <stop offset="1" stopColor="#0a1120" />
          </linearGradient>
          <linearGradient id="g-pcb" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0f3a4a" />
            <stop offset="1" stopColor="#082f3a" />
          </linearGradient>
          <linearGradient id="g-shield" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e2e8f0" />
            <stop offset="1" stopColor="#94a3b8" />
          </linearGradient>
          <filter id="f-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {LINKS.map((l) => (
            <path key={l.id} id={`p-${l.id}`} d={l.d} />
          ))}
        </defs>

        {/* Layer 0: stars (far) */}
        <g style={{ transform: `translate(${tilt.x * -8}px, ${tilt.y * -8}px)`, transition: 'transform .3s ease-out' }}>
          {STARS.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.s} fill="#cbd5e1" className="anim-twinkle" style={{ animationDelay: `${s.d}s` }} />
          ))}
        </g>

        {/* Layer 1: globe + orbit (mid) */}
        <g style={{ transform: `translate(${tilt.x * -16}px, ${tilt.y * -16}px)`, transition: 'transform .3s ease-out' }}>
          <Globe cx={455} cy={430} r={150} />
          <path id="orbit-a" d="M75 300 a380 190 0 1 0 760 0 a380 190 0 1 0 -760 0" fill="none" stroke={C.gold} strokeOpacity=".16" strokeDasharray="3 7" />
          <path id="orbit-b" d="M155 330 a300 250 0 1 0 600 0 a300 250 0 1 0 -600 0" fill="none" stroke={C.teal} strokeOpacity=".1" strokeDasharray="2 9" transform="rotate(-14 455 330)" />
          {[
            { orbit: 'orbit-a', dur: 70, begin: -18 },
            { orbit: 'orbit-b', dur: 95, begin: -60 },
          ].map((o) => (
            <g key={o.orbit} opacity=".75">
              <g>
                <animateMotion dur={`${o.dur}s`} begin={`${o.begin}s`} repeatCount="indefinite">
                  <mpath href={`#${o.orbit}`} />
                </animateMotion>
                <Satellite scale={0.3} />
              </g>
            </g>
          ))}
        </g>

        {/* Layer 2: links, packets, nodes (near) */}
        <g style={{ transform: `translate(${tilt.x * -26}px, ${tilt.y * -26}px)`, transition: 'transform .3s ease-out' }}>
          {LINKS.map((l) => {
            const dim = connected && !connected.links.has(l.id);
            const hi = connected?.links.has(l.id);
            return (
              <g key={l.id} opacity={dim ? 0.12 : 1} style={{ transition: 'opacity .25s' }}>
                <use href={`#p-${l.id}`} fill="none" stroke={l.color} strokeOpacity={hi ? 0.35 : 0.14} strokeWidth={hi ? 7 : 5} strokeLinecap="round" />
                <use
                  href={`#p-${l.id}`}
                  fill="none"
                  stroke={l.color}
                  strokeOpacity={hi ? 0.95 : 0.55}
                  strokeWidth="1.4"
                  strokeDasharray={l.dashed ? '4 6' : '10 10'}
                  className="anim-dash"
                  style={{ animationDuration: `${l.speed / 2}s` }}
                />
                {[0, 1, 2].map((k) => (
                  <circle key={k} r={hi ? 4 : 3} fill={l.color} filter="url(#f-glow)">
                    <animateMotion dur={`${l.speed}s`} begin={`${(k * l.speed) / 3}s`} repeatCount="indefinite" rotate="auto">
                      <mpath href={`#p-${l.id}`} />
                    </animateMotion>
                  </circle>
                ))}
              </g>
            );
          })}

          {NODES.map((n, i) => {
            const dim = connected && !connected.ids.has(n.id);
            const isActive = active === n.id;
            return (
              <g
                key={n.id}
                transform={`translate(${n.x} ${n.y})`}
                opacity={dim ? 0.3 : 1}
                style={{ transition: 'opacity .25s', cursor: 'pointer' }}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  setPinned((p) => (p === n.id ? null : n.id));
                }}
                tabIndex={0}
                role="button"
                aria-label={`${n.label} – ${n.role}`}
                onFocus={() => setHover(n.id)}
                onBlur={() => setHover(null)}
              >
                <g style={{ transform: `scale(${isActive ? 1.08 : 1})`, transition: 'transform .25s cubic-bezier(.2,.7,.2,1)' }}>
                  <g className={n.kind === 'satellite' ? 'anim-float' : undefined}>
                    {n.kind === 'satellite' && <Satellite scale={n.scale} />}
                    {n.kind === 'station' && <GroundStation />}
                    {n.kind === 'server' && <ServerRack />}
                    {n.kind === 'laptop' && <Laptop />}
                    {n.kind === 'esp32' && <Esp32 sensor={n.sensor!} delay={i * 0.45} />}
                  </g>
                </g>
                {isActive && (
                  <circle r={n.kind === 'esp32' ? 44 : 92 * (n.scale ?? 1)} fill="none" stroke={C.teal} strokeOpacity=".35" strokeDasharray="3 5" className="anim-spin" />
                )}
                <text
                  y={n.kind === 'esp32' ? 34 : n.kind === 'server' ? 100 : n.kind === 'laptop' ? 60 : n.kind === 'station' ? 72 : -56 * (n.scale ?? 1) + (n.scale ? -4 : 0)}
                  textAnchor="middle"
                  fontSize={n.kind === 'esp32' ? 9.5 : 11}
                  fill={isActive ? '#ccfbf1' : '#94a3b8'}
                  fontFamily={n.kind === 'esp32' ? 'var(--font-mono)' : 'var(--font-inter)'}
                  fontWeight={600}
                  style={{ transition: 'fill .2s' }}
                >
                  {n.kind === 'esp32' ? n.label.replace('ESP32-', '') : n.label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Inspector card */}
      {activeNode && (
        <div
          key={activeNode.id}
          className="pointer-events-none absolute z-10 w-[224px]"
          style={{
            left: `clamp(116px, ${(activeNode.x / W) * 100}%, calc(100% - 116px))`,
            top: `${(activeNode.y / H) * 100}%`,
            transform: `translate(-50%, ${activeNode.y > H * 0.55 ? 'calc(-100% - 64px)' : '56px'})`,
          }}
        >
        <div className="animate-fade-up rounded-xl border border-white/10 bg-ink-900/95 p-3.5 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            <span className="font-mono text-xs font-semibold text-slate-100">{activeNode.label}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">{activeNode.role}</p>
          <dl className="mt-2.5 space-y-1.5 border-t border-white/5 pt-2.5">
            {linksOf(activeNode.id).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between text-[11px]">
                <dt className="text-slate-400">{k}</dt>
                <dd className="font-mono tabular-nums text-slate-100">{v}</dd>
              </div>
            ))}
          </dl>
          {pinned === activeNode.id && <p className="mt-2 text-[10px] text-brand-300">Pinned · tap anywhere to release</p>}
        </div>
        </div>
      )}
    </div>
  );
}
