/** @jest-environment node */
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/studios/search/route';
import { db } from '@/lib/db';
import { searchCentre as geocodeAddress } from '@/lib/maps-server';
import { refundAdjustedMembershipEnds } from '@/lib/payments/refunds/membership-projection';
import { getDailyStudioShuffleSeed, getPublicStudiosBrowsePage } from '@/lib/studios/public-browse';

jest.mock('@/lib/db', () => ({ db: {
  studio_profiles: { findMany: jest.fn() },
  reviews: { groupBy: jest.fn() },
} }));
jest.mock('@/lib/maps-server', () => ({ searchCentre: jest.fn() }));
jest.mock('@/lib/payments/refunds/membership-projection', () => ({ refundAdjustedMembershipEnds: jest.fn() }));
jest.mock('@/lib/error-logging', () => ({ handleApiError: () => ({ error: 'synthetic failure' }) }));
jest.mock('@/lib/logger', () => ({ logger: { warn: jest.fn() } }));

const findMany = db.studio_profiles.findMany as jest.Mock;
const ratings = db.reviews.groupBy as jest.Mock;
const geocode = geocodeAddress as jest.Mock;
const adjustedEnds = refundAdjustedMembershipEnds as jest.Mock;
const ids = (rows: { id: string }[]) => rows.map(row => row.id);

function fixture(index: number) {
  const id = String(index).padStart(4, '0');
  return {
    id, name: `Studio ${index}`, city: 'Testville', latitude: 0, longitude: 0, show_exact_location: true,
    is_verified: true, is_premium: true, is_featured: true, phone: 'private-phone', show_phone: false,
    short_about: 'public text', description: 'long description', full_address: 'private-address',
    created_at: new Date(Date.UTC(2026, 0, index)), updated_at: new Date(Date.UTC(2026, 1, index)),
    users: {
      id: `owner-${id}`, username: `member-${id}`, avatar_url: null, display_name: 'Fixture',
      role: 'ADMIN', membership_tier: 'BASIC', subscriptions: [{ current_period_end: new Date('2099-01-01'), status: 'ACTIVE' }],
    },
    studio_images: [1, 2, 3].map(i => ({ image_url: `image-${i}`, alt_text: null })),
    studio_services: [{ service: 'ZOOM' }],
    studio_studio_types: [{ studio_type: 'RECORDING' }],
    _count: { reviews: 0 },
  };
}

// Simulate keyset paging and Prisma selects, returning detail rows in reverse
// order so a mistaken reliance on SQL IN ordering is visible.
function listings(rows: ReturnType<typeof fixture>[]) {
  findMany.mockImplementation(async ({ where, select, take }) => {
    let matching = rows.filter(row => row.id > (where.id?.gt ?? '') && (!where.city || row.city));
    for (const condition of where.AND ?? []) {
      if (condition.id?.in) matching = matching.filter(row => condition.id.in.includes(row.id));
      if (condition.latitude) matching = matching.filter(row =>
        row.latitude >= condition.latitude.gte && row.latitude <= condition.latitude.lte);
      if (condition.longitude) matching = matching.filter(row =>
        row.longitude >= condition.longitude.gte && row.longitude <= condition.longitude.lte);
    }
    if (where.id?.in) matching = matching.filter(row => where.id.in.includes(row.id)).reverse();
    return matching.slice(0, take).map(row => ({
      ...Object.fromEntries(Object.entries(row).filter(([key]) => select[key])),
      studio_images: row.studio_images.slice(0, select.studio_images.take),
    }));
  });
}

async function search(query: string) {
  const response = await GET(new NextRequest(`http://localhost/api/studios/search?${query}`));
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  return response.json();
}

beforeEach(() => {
  jest.resetAllMocks();
  adjustedEnds.mockResolvedValue(new Map());
  geocode.mockResolvedValue(null);
});

test('browse and API share daily ranking, pins and pages beyond 500; only page cards are hydrated', async () => {
  const rows = Array.from({ length: 517 }, (_, i) => fixture(i + 1));
  rows[0]!.city = '';
  rows[1]!.studio_images = [];
  rows[2]!.is_verified = false;
  rows[516]!.users.username = 'VoiceoverGuy';
  listings(rows);
  const { response, seed } = await getPublicStudiosBrowsePage({ page: 18 });
  expect(seed).toBe(getDailyStudioShuffleSeed());
  expect(response.pagination).toEqual({
    page: 18, limit: 30, offset: 510, totalCount: 516, totalPages: 18,
    hasNextPage: false, hasPrevPage: true, hasMore: false,
  });
  expect(response.mapMarkers).toHaveLength(517);
  expect(response.mapMarkers![0]!.studio_images).toHaveLength(1);
  expect(ids(response.studios).slice(-2)).toEqual(['0003', '0002']);
  expect(findMany).toHaveBeenCalledTimes(4);
  const calls = findMany.mock.calls.map(([args]) => args);
  for (const call of calls) {
    expect(call.where).toMatchObject({
      status: 'ACTIVE', is_profile_visible: true, admin_review: false,
      users: { status: 'ACTIVE', deletion_status: 'ACTIVE', deletion_requested_at: null, deletion_scheduled_for: null },
      latitude: { not: null }, longitude: { not: null },
    });
  }
  for (const scan of calls.slice(0, 3)) {
    expect(scan).toMatchObject({ take: 250, orderBy: { id: 'asc' }, select: { studio_images: { take: 1 } } });
    for (const field of ['phone', 'description', 'short_about', 'studio_services', '_count']) {
      expect(scan.select).not.toHaveProperty(field);
    }
  }
  expect(calls[3].where.id.in).toEqual(ids(response.studios));
  const api = await search(`page=18&seed=${seed}`);
  expect(api).toMatchObject(JSON.parse(JSON.stringify(response)));
  const first = await search(`seed=${seed}&limit=30`);
  expect(first.studios[0].id).toBe('0517');
  const next = await search(`seed=${seed}&limit=12&offset=30&page=3`);
  expect(next.pagination.offset).toBe(30);
  const combined = await search(`seed=${seed}&limit=42`);
  expect(ids([...first.studios, ...next.studios])).toEqual(ids(combined.studios));
  expect(ratings).not.toHaveBeenCalled();
});

test('advances past two fully rejected batches and reapplies requested type after refund-adjusted limits', async () => {
  const rows = Array.from({ length: 502 }, (_, i) => fixture(i + 1));
  for (const row of rows) {
    row.studio_studio_types.push({ studio_type: 'VOICEOVER' });
    row.users.role = 'USER';
  }
  rows[500]!.users.membership_tier = 'PREMIUM';
  rows[501]!.users.membership_tier = 'PREMIUM';
  adjustedEnds.mockResolvedValue(new Map([['owner-0501', null]]));
  listings(rows);
  const api = await search('studioTypes=voice%20over');
  expect(ids(api.studios)).toEqual(['0502']);
  expect(ids(api.mapMarkers)).toEqual(['0502']);
  expect(api.pagination.totalCount).toBe(1);
  expect(adjustedEnds).toHaveBeenCalledTimes(1);
  expect(adjustedEnds).toHaveBeenCalledWith(['owner-0501', 'owner-0502'], expect.any(Date));
  expect(api.studios[0].phone).toBeNull();
  for (const hidden of ['private-phone', 'membership_tier', 'subscriptions', 'role', 'private-address']) {
    expect(JSON.stringify(api)).not.toContain(hidden);
  }
});

test('radius uses public points beyond 500, including real zeroes and near-edge approximate pins', async () => {
  const rows = Array.from({ length: 503 }, (_, i) => fixture(i + 1));
  for (const row of rows.slice(0, 500)) {
    row.latitude = 0.014;
    row.longitude = 0.014; // inside the coarse box but outside the circle
  }
  rows[500]!.latitude = 0.009;
  rows[501]!.longitude = 0.006;
  rows[502]!.latitude = 0.001409;
  rows[502]!.show_exact_location = false;
  listings(rows);
  const api = await search('location=Origin&radius=1&lat=0&lng=0&sortBy=distance&limit=2');
  expect(geocode).not.toHaveBeenCalled();
  expect(api.searchCoordinates).toEqual({ lat: 0, lng: 0 });
  expect(api.searchCoordinatesApproximate).toBe(false);
  expect(ids(api.studios)).toEqual(['0503', '0502']);
  expect(api.studios[0].distance).toBe(0);
  expect(api.pagination.totalCount).toBe(3);
  expect(ids(api.mapMarkers)).toEqual(['0501', '0502', '0503']);
  expect(JSON.stringify(api)).not.toContain('0.001409');
});

test('geocode failure reports a projected, approximate origin; basic cards and pins are limited', async () => {
  const row = fixture(1);
  row.users.role = 'USER';
  row.show_phone = true;
  row.show_exact_location = false;
  row.latitude = 0.0011;
  row.studio_studio_types.push({ studio_type: 'VOICEOVER' });
  const second = fixture(2);
  second.latitude = 0.006;
  listings([row, second]);
  geocode.mockRejectedValueOnce(new Error('provider unavailable'));
  const api = await search('location=Testville&radius=2');
  expect(api).toMatchObject({
    geocodingFailed: true, searchCoordinatesApproximate: true, searchCoordinates: { lat: 0.003, lng: 0 },
  });
  expect(findMany.mock.calls[0]![0].where.AND).toEqual([{ OR: [
    expect.objectContaining({ show_address: true, show_exact_location: true }),
    { city: { contains: 'Testville', mode: 'insensitive' } },
  ] }]);
  expect(api.studios[1]).toMatchObject({
    id: '0001', phone: null, latitude: 0, is_premium: false, is_verified: false, is_featured: false,
    studio_studio_types: [{ studio_type: 'RECORDING' }],
  });
  expect(api.studios[1].studio_images).toHaveLength(2);
  expect(api.mapMarkers[0]).toMatchObject({ latitude: 0, is_verified: false });
  expect(api.mapMarkers[0].studio_images).toHaveLength(1);
  expect(JSON.stringify(api)).not.toContain('0.0011');
});

test('explicit sort overrides pinning, keeps stable ties, and uses approved averages for rating only', async () => {
  const rows = [fixture(1), fixture(2), fixture(3)];
  rows[0]!.name = 'Zulu';
  rows[0]!.users.username = 'VoiceoverGuy';
  rows[1]!.name = rows[2]!.name = 'Alpha';
  listings(rows);
  expect(ids((await search('sortBy=name')).studios)).toEqual(['0002', '0003', '0001']);
  expect(ids((await search('sortBy=name&sort_order=desc')).studios)).toEqual(['0001', '0002', '0003']);
  expect(ids((await search('sortBy=created_at&sortOrder=desc')).studios)).toEqual(['0003', '0002', '0001']);
  expect(ratings).not.toHaveBeenCalled();
  ratings.mockResolvedValue([{ studio_id: '0002', _avg: { rating: 5 } }, { studio_id: '0003', _avg: { rating: 3 } }]);
  expect(ids((await search('sortBy=rating&sort_order=desc')).studios)).toEqual(['0002', '0003', '0001']);
  expect(ratings).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'APPROVED' }) }));
});

test('map ID requests restrict both pins and cards; invalid pagination fails before scanning', async () => {
  listings([fixture(1), fixture(2)]);
  const invalid = await GET(new NextRequest('http://localhost/api/studios/search?limit=2.2'));
  expect(invalid.status).toBe(400);
  expect(findMany).not.toHaveBeenCalled();
  const api = await search('ids=0002');
  expect(ids(api.mapMarkers)).toEqual(['0002']);
  expect(ids(api.studios)).toEqual(['0002']);
});
