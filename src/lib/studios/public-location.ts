interface LocationInput {
  latitude?: unknown;
  longitude?: unknown;
  show_exact_location?: boolean | null;
  show_address?: boolean | null;
  show_directions?: boolean | null;
  full_address?: string | null;
}

function coordinate(value: unknown, limit: number): number | null {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

/** Stable cell centre, not a reversible offset from the private pin. */
export function publicMapPoint(input: LocationInput, approximateOnly = false) {
  const latitude = coordinate(input.latitude, 90);
  const longitude = coordinate(input.longitude, 180);
  if (latitude === null || longitude === null) return { latitude: null, longitude: null };
  if (!approximateOnly && input.show_exact_location === true) return { latitude, longitude };
  const grid = (value: number) => Number((Math.round(value / 0.003) * 0.003).toFixed(3));
  return { latitude: grid(latitude), longitude: grid(longitude) };
}

export function publicProfileLocation(input: LocationInput) {
  const show_exact_location = input.show_exact_location === true;
  const show_address = input.show_address === true && show_exact_location;
  const point = publicMapPoint(input);
  const full_address = show_address ? input.full_address?.trim() || '' : '';
  return {
    ...point,
    full_address,
    show_exact_location,
    show_address,
    show_directions: input.show_directions === true && show_exact_location
      && (point.latitude !== null || Boolean(full_address)),
  };
}
