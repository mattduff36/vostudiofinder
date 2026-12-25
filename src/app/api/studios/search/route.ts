import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { studioSearchSchema, type StudioSearchInput } from '@/lib/validations/studio';
import { handleApiError } from '@/lib/error-logging';
import { type Prisma, ServiceType, StudioType } from '@prisma/client';
import { calculateDistance } from '@/lib/maps';
import { searchCentre as geocodeAddress } from '@/lib/maps-server';
import { buildPublicStudiosPage } from '@/lib/studios/public-browse';
import { loadPublicCandidates } from '@/lib/studios/public-candidates';

const typeAliases = new Map<string, StudioType>([
  ['podcasting', 'PODCAST'], ['voice over', 'VOICEOVER'], ['voice over studio', 'VOICEOVER'],
  ['voiceover studio', 'VOICEOVER'], ['broadcast', 'VOICEOVER'], ['radio', 'VOICEOVER'],
  ['tv', 'VOICEOVER'], ['television', 'VOICEOVER'], ['music', 'RECORDING'],
  ['audio', 'RECORDING'], ['sound', 'RECORDING'],
]);
const serviceAliases = new Map<string, ServiceType>([
  ['source connect', 'SOURCE_CONNECT'], ['source connect nexus', 'SOURCE_CONNECT_NOW'],
  ['source connect now', 'SOURCE_CONNECT_NOW'], ['sessionlinkpro', 'SESSION_LINK_PRO'],
  ['session link pro', 'SESSION_LINK_PRO'],
]);

function parseSearch(params: URLSearchParams) {
  const numeric = (key: string) => params.get(key) ? Number(params.get(key)) : undefined;
  const list = (value: string | null) => value?.split(',').map(item => item.trim()).filter(Boolean);
  return studioSearchSchema.safeParse({
    query: params.get('q') || undefined,
    location: params.get('location') || undefined,
    radius: numeric('radius'),
    lat: numeric('lat'),
    lng: numeric('lng'),
    studio_studio_types: list(params.get('studioTypes') || params.get('studio_type') || params.get('type')),
    studio_services: list(params.get('services')),
    equipment: list(params.get('equipment')),
    studioId: params.get('studioId') || undefined,
    ids: list(params.get('ids')),
    page: numeric('page'),
    limit: numeric('limit'),
    offset: numeric('offset'),
    seed: numeric('seed'),
    sortBy: params.get('sortBy') || undefined,
    sort_order: params.get('sort_order') || params.get('sortOrder') || undefined,
  });
}

function publicAddress(text: string): Prisma.studio_profilesWhereInput {
  return { show_address: true, show_exact_location: true, full_address: { contains: text, mode: 'insensitive' } };
}

function searchFilters(params: StudioSearchInput) {
  const filters: Prisma.studio_profilesWhereInput[] = [];
  const { studioId, ids, query, studio_studio_types: types, studio_services: services, equipment } = params;
  if (studioId) filters.push({ id: studioId });
  if (ids?.length) filters.push({ id: { in: ids } });
  if (query) {
    const matchingServices = Object.values(ServiceType).filter(s => s.toLowerCase().includes(query.toLowerCase()));
    filters.push({ OR: [
      { name: { contains: query, mode: 'insensitive' } },
      { description: { contains: query, mode: 'insensitive' } },
      { studio_services: { some: { service: { in: matchingServices } } } },
      publicAddress(query),
    ] });
  }
  const requestedTypes = (types ?? []).map(type => typeAliases.get(type.toLowerCase()) ?? type.toUpperCase());
  if (requestedTypes.length) {
    const validTypes = Object.values(StudioType).filter(type => requestedTypes.includes(type));
    filters.push({ studio_studio_types: { some: { studio_type: { in: validTypes } } } });
  }
  if (services?.length) {
    const requested = services.map(service => serviceAliases.get(service.toLowerCase()) ?? service.toUpperCase());
    const validServices = Object.values(ServiceType).filter(service => requested.includes(service));
    filters.push({ studio_services: { some: { service: { in: validServices } } } });
  }
  if (equipment?.length) {
    filters.push({ OR: equipment.flatMap(term => [
      { name: { contains: term, mode: 'insensitive' as const } },
      { description: { contains: term, mode: 'insensitive' as const } },
    ]) });
  }
  return { filters, requestedTypes };
}

interface Coordinates {
  lat: number;
  lng: number;
}

// Conservative prefilter only: allow for publicMapPoint's 0.003-degree grid.
// Skip longitude near the poles or date line; final distances use public points only.
function radiusBounds({ lat, lng }: Coordinates, miles: number): Prisma.studio_profilesWhereInput {
  const delta = miles / 68 + 0.003;
  const bounds: Prisma.studio_profilesWhereInput = { latitude: { gte: lat - delta, lte: lat + delta } };
  const maxLatitude = Math.abs(lat) + delta;
  if (maxLatitude < 90) {
    const width = delta / Math.cos(maxLatitude * Math.PI / 180);
    if (Math.abs(lng) + width < 180) bounds.longitude = { gte: lng - width, lte: lng + width };
  }
  return bounds;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const result = parseSearch(searchParams);
    if (!result.success || ![result.data.page, result.data.limit, result.data.offset].every(Number.isSafeInteger)) {
      return NextResponse.json({ error: 'Invalid search parameters' }, { status: 400 });
    }
    const params = result.data;
    const { location, radius, lat, lng } = params;
    const { filters, requestedTypes } = searchFilters(params);
    let searchCoordinates: Coordinates | null = null;
    let geocodingFailed = false;
    let searchCoordinatesApproximate = false;
    if (radius || params.sortBy === 'distance') {
      if (lat !== undefined && lng !== undefined) {
        searchCoordinates = { lat, lng };
      } else if (location) {
        try {
          const point = await geocodeAddress(location);
          if (point && Number.isFinite(point.lat) && Number.isFinite(point.lng)
            && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) {
            searchCoordinates = { lat: point.lat, lng: point.lng };
            searchCoordinatesApproximate = 'approximate' in point && point.approximate === true;
          }
        } catch {
          logger.warn('Studio search geocoding failed; falling back to public location text');
        }
        geocodingFailed = !searchCoordinates;
      }
    }
    if (searchCoordinates && radius) {
      filters.push(radiusBounds(searchCoordinates, radius));
    } else if (location) {
      filters.push({ OR: [publicAddress(location), { city: { contains: location, mode: 'insensitive' } }] });
    }

    let candidates = await loadPublicCandidates(filters, requestedTypes, params.sortBy === 'created_at');
    if (geocodingFailed && candidates.length) {
      const latSum = candidates.reduce((sum, c) => sum + c.marker.latitude, 0);
      const lngSum = candidates.reduce((sum, c) => sum + c.marker.longitude, 0);
      searchCoordinates = { lat: latSum / candidates.length, lng: lngSum / candidates.length };
      searchCoordinatesApproximate = true;
    }
    if (searchCoordinates) {
      const origin = searchCoordinates;
      candidates = candidates.filter(candidate => {
        const { latitude, longitude } = candidate.marker;
        candidate.distance = calculateDistance(origin.lat, origin.lng, latitude, longitude) * 0.621371;
        return radius === undefined || candidate.distance <= radius;
      });
    }

    // The schema defaults sortBy to name and offset to zero. Neither is an
    // explicit request to override the daily order or a page-derived offset.
    const { response } = await buildPublicStudiosPage(candidates, {
      page: params.page,
      limit: params.limit,
      ...(searchParams.has('offset') ? { offset: params.offset } : {}),
      ...(params.seed !== undefined ? { seed: params.seed } : {}),
      ...(searchParams.get('sortBy') ? { sortBy: params.sortBy, sortOrder: params.sort_order } : {}),
    });
    return NextResponse.json({
      ...response,
      filters: {
        query: params.query,
        location,
        studio_studio_types: params.studio_studio_types,
        studio_services: params.studio_services,
      },
      searchCoordinates,
      searchRadius: radius ?? null,
      geocodingFailed,
      searchCoordinatesApproximate,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(handleApiError(error, request), { status: 500 });
  }
}
