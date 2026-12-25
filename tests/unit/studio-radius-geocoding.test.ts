/** @jest-environment node */
jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@/lib/db', () => ({ db: { studio_profiles: { findMany: jest.fn() } } }));
jest.mock('@/lib/cache', () => ({ cache: {} }));
jest.mock('@/lib/error-logging', () => ({ handleApiError: jest.fn() }));
jest.mock('@/lib/subscriptions/public-entitlements', () => ({
  applyPublicTierLimits: (studio: unknown) => studio,
  effectivePublicTier: () => 'BASIC',
  publicMembershipSelect: {},
  publicOwner: (user: unknown) => user,
  resolvePublicTiers: async () => new Map(),
}));

import { NextRequest } from 'next/server';
import { GET } from '@/app/api/studios/search/route';
import { db } from '@/lib/db';

it('returns nearby towns for a typed radius search via the dedicated key', async () => {
  const env = process.env;
  process.env = { ...env, GOOGLE_MAPS_GEOCODING_API_KEY: 'test-geocoder-key' };
  const centre = { lat: 53.6833, lng: -1.4977 };
  const findMany = jest.mocked(db.studio_profiles.findMany);
  const fixtures = [
    { id: 'wakefield', city: 'Wakefield', latitude: centre.lat, longitude: centre.lng },
    { id: 'leeds', city: 'Leeds', latitude: 53.8008, longitude: -1.5491 },
    { id: 'york', city: 'York', latitude: 53.959, longitude: -1.0815 },
  ].map((studio) => ({ ...studio, users: { id: studio.id }, studio_images: [],
    studio_studio_types: [{ studio_type: 'VOICEOVER' }] }));
  findMany.mockResolvedValue(fixtures as never);
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ status: 'OK', results: [{
      geometry: { location: centre }, formatted_address: 'Wakefield, UK', address_components: [],
    }] }),
  } as Response);

  try {
    const base = 'http://localhost/api/studios/search?location=Wakefield&radius=10&seed=123';
    const typed = await GET(new NextRequest(base));
    expect(typed.status).toBe(200);
    const typedData = await typed.json();
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('key')).toBe('test-geocoder-key');
    expect(typedData.studios.map((studio: { id: string }) => studio.id).sort()).toEqual(['leeds', 'wakefield']);
    const coordinates = await GET(new NextRequest(base + '&lat=53.6833&lng=-1.4977'));
    expect(coordinates.status).toBe(200);
    expect(await coordinates.json()).toEqual(typedData);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0][0]?.where?.AND).toEqual([expect.objectContaining({ latitude: expect.any(Object), longitude: expect.any(Object) })]);
  } finally {
    process.env = env;
    fetchMock.mockRestore();
    findMany.mockReset();
  }
});
