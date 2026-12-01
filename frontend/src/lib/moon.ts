/**
 * Lunar phase from the mean synodic month, anchored to the new moon of 2000-01-06 18:14 UTC.
 * Accurate to within roughly half a day — plenty for rendering the correct phase and lit side.
 */
export const SYNODIC_MONTH = 29.530588853;
const REF_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);

export interface MoonPhase {
  /** Days since the last new moon (0 – 29.53). */
  age: number;
  /** 0 = new, 0.5 = full, 1 = next new. */
  fraction: number;
  /** Phase angle in radians: 0 = new, π = full. */
  angle: number;
  /** Fraction of the visible disc that is lit (0 – 1). */
  illumination: number;
  waxing: boolean;
  name: string;
}

const NAMES: Array<[number, string]> = [
  [1.84566, 'New Moon'],
  [5.53699, 'Waxing Crescent'],
  [9.22831, 'First Quarter'],
  [12.91963, 'Waxing Gibbous'],
  [16.61096, 'Full Moon'],
  [20.30228, 'Waning Gibbous'],
  [23.99361, 'Last Quarter'],
  [27.68493, 'Waning Crescent'],
  [SYNODIC_MONTH + 1, 'New Moon'],
];

export function moonPhase(date: Date = new Date()): MoonPhase {
  const days = (date.getTime() - REF_NEW_MOON_MS) / 86_400_000;
  const age = ((days % SYNODIC_MONTH) + SYNODIC_MONTH) % SYNODIC_MONTH;
  const fraction = age / SYNODIC_MONTH;
  const angle = fraction * Math.PI * 2;
  return {
    age,
    fraction,
    angle,
    illumination: (1 - Math.cos(angle)) / 2,
    waxing: fraction < 0.5,
    name: NAMES.find(([limit]) => age < limit)![1],
  };
}
