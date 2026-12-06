import { NextResponse } from 'next/server';

/**
 * Orbital elements (TLE) for a few well-known satellites, fetched from CelesTrak and cached in
 * memory. CelesTrak sends no CORS headers and asks clients not to re-download more often than
 * every couple of hours, so the browser gets them from here and does the SGP4 maths itself.
 * Nothing about the visitor is sent to CelesTrak — only the fixed catalogue numbers below.
 */
export const dynamic = 'force-dynamic';

const CATALOG: Array<{ id: number; name: string }> = [
  { id: 25544, name: 'ISS' },
  { id: 48274, name: 'Tiangong' },
  { id: 20580, name: 'Hubble' },
  { id: 49260, name: 'Landsat 9' },
  { id: 25994, name: 'Terra' },
  { id: 27424, name: 'Aqua' },
  { id: 33591, name: 'NOAA 19' },
  { id: 43013, name: 'NOAA 20' },
];

const TTL_MS = 6 * 3600_000;
const RETRY_MS = 10 * 60_000;

interface Tle { id: number; name: string; line1: string; line2: string }
let cache: { at: number; tles: Tle[] } | null = null;
let lastFailure = 0;
let inflight: Promise<Tle[]> | null = null;

async function fetchOne(sat: { id: number; name: string }): Promise<Tle | null> {
  const res = await fetch(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${sat.id}&FORMAT=TLE`, {
    headers: { 'User-Agent': 'esp32-dashboard (login globe)' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const lines = (await res.text()).split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const line1 = lines.find((l) => l.startsWith('1 '));
  const line2 = lines.find((l) => l.startsWith('2 '));
  return line1 && line2 ? { id: sat.id, name: sat.name, line1, line2 } : null;
}

async function refresh(): Promise<Tle[]> {
  const got = await Promise.all(CATALOG.map((s) => fetchOne(s).catch(() => null)));
  const tles = got.filter((t): t is Tle => !!t);
  if (!tles.length) throw new Error('CelesTrak returned no elements');
  cache = { at: Date.now(), tles };
  return tles;
}

export async function GET() {
  const now = Date.now();
  const fresh = cache && now - cache.at < TTL_MS;
  if (!fresh && now - lastFailure > RETRY_MS) {
    inflight ??= refresh().finally(() => (inflight = null));
    try {
      await inflight;
    } catch {
      lastFailure = now;
    }
  }
  if (!cache) return NextResponse.json({ error: 'Satellite data is unavailable right now' }, { status: 503 });
  return NextResponse.json(
    { fetchedAt: new Date(cache.at).toISOString(), source: 'CelesTrak', satellites: cache.tles },
    { headers: { 'Cache-Control': 'public, max-age=1800' } },
  );
}
