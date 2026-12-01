import { Injectable } from '@nestjs/common';
import { City, Country, State } from 'country-state-city';

export interface GeoPoint {
  latitude: number;
  longitude: number;
  precision: 'city' | 'region' | 'country';
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Offline place → coordinates lookup (GeoNames-derived data from `country-state-city`).
 * No external geocoding service is called, so device locations never leave the server.
 */
@Injectable()
export class GeoService {
  private readonly cache = new Map<string, GeoPoint | null>();

  resolve(place: { city?: string; region?: string; country?: string }): GeoPoint | null {
    if (!place.country) return null;
    const key = [place.city, place.region, place.country].map((v) => norm(v ?? '')).join('|');
    if (this.cache.has(key)) return this.cache.get(key)!;
    const result = this.lookup(place);
    this.cache.set(key, result);
    return result;
  }

  private lookup({ city, region, country }: { city?: string; region?: string; country?: string }): GeoPoint | null {
    const cn = norm(country!);
    const c = Country.getAllCountries().find((x) => norm(x.name) === cn || x.isoCode.toLowerCase() === cn);
    if (!c) return null;

    // Region: exact, or one name contains the other ("National Capital Territory of Delhi" ⊃ "Delhi").
    const states = State.getStatesOfCountry(c.isoCode);
    const rn = region ? norm(region) : '';
    const state = rn
      ? states.find((s) => norm(s.name) === rn) ?? states.find((s) => rn.includes(norm(s.name)) || norm(s.name).includes(rn))
      : undefined;

    if (city) {
      const cityN = norm(city);
      const matches = City.getCitiesOfCountry(c.isoCode)?.filter((x) => norm(x.name) === cityN) ?? [];
      const best = (state && matches.find((m) => m.stateCode === state.isoCode)) ?? matches[0];
      if (best?.latitude && best.longitude) return { latitude: +best.latitude, longitude: +best.longitude, precision: 'city' };
    }
    if (state?.latitude && state.longitude) return { latitude: +state.latitude, longitude: +state.longitude, precision: 'region' };
    if (c.latitude && c.longitude) return { latitude: +c.latitude, longitude: +c.longitude, precision: 'country' };
    return null;
  }
}
