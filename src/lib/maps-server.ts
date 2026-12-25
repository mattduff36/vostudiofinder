import 'server-only';

import { geocodeWithKey, type GeocodeResult } from './maps';

/** Use a dedicated server credential, never a website-restricted browser key. */
export function geocodeAddress(address: string): Promise<GeocodeResult | null> {
  return geocodeWithKey(address, process.env.GOOGLE_MAPS_GEOCODING_API_KEY?.trim() || undefined);
}

/** Transient searches only. Never persist the fallback result as a studio address. */
export async function searchCentre(address: string) {
  const key = process.env.MAPBOX_API_KEY;
  const point = await geocodeAddress(address);
  if (point || !key) return point;
  const path = encodeURIComponent(address.trim());
  const url = new URL('https://api.mapbox.com/geocoding/v5/mapbox.places/' + path + '.json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('access_token', key);
  const response = await fetch(url, { signal: AbortSignal.timeout(4500), cache: 'no-store' });
  if (!response.ok) return null;
  const result = (await response.json()).features?.[0];
  if (!Array.isArray(result?.center)) return null;
  const [lng, lat] = result.center;
  return { lat, lng, approximate: true };
}
