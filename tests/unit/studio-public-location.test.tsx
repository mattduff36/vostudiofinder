/** @jest-environment node */
import { Children, type ReactElement } from 'react';
import { NextRequest } from 'next/server';
import Home from '@/app/page';
import Profile, { generateMetadata } from '@/app/[username]/page';
import { GET as search } from '@/app/api/studios/search/route';
import { GET as suggestions } from '@/app/api/search/suggestions/route';
import { GET as userSuggestions } from '@/app/api/search/users/route';
import { getPublicStudiosBrowsePage } from '@/lib/studios/public-browse';
import { publicMapPoint, publicProfileLocation } from '@/lib/studios/public-location';
import { db } from '@/lib/db';

jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => null) }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/db', () => ({ db: {
  users: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(async () => 1) },
  studio_profiles: { findMany: jest.fn(), count: jest.fn(async () => 1) },
} }));
jest.mock('@/lib/error-logging', () => ({ handleApiError: () => ({ error: 'synthetic request failed' }) }));
jest.mock('@/lib/maps', () => ({ geocodeAddress: jest.fn(), calculateDistance: jest.fn(() => 0) }));
jest.mock('@/components/studio/profile/ModernStudioProfileV3', () => ({ ModernStudioProfileV3: () => null }));
jest.mock('@/components/home/HomePage', () => ({ HomePage: () => null }));
jest.mock('@/components/profile/EnhancedUserProfile', () => ({ EnhancedUserProfile: () => null }));

const base = {
  id: 'test-studio',
  name: 'Studio Fixture',
  city: 'London',
  latitude: 51.50732199,
  longitude: -0.12765432,
  show_exact_location: true,
  show_address: true,
  show_directions: true,
  full_address: '99 Synthetic Lane',
  location: 'Legacy precise fixture',
  abbreviated_address: 'Synthetic private alias',
  is_profile_visible: true,
  status: 'ACTIVE',
  users: { id: 'test-owner', username: 'studio-fixture', role: 'ADMIN' },
  reviews: [],
  studio_images: [],
  studio_services: [],
  studio_studio_types: [{ studio_type: 'RECORDING' }],
  _count: { reviews: 0 },
};
const area = { latitude: 51.507, longitude: -0.129 };
const route = (path: string) => new NextRequest('http://localhost' + path);
const params = { params: Promise.resolve({ username: 'studio-fixture' }) };
const findMany = db.studio_profiles.findMany as jest.Mock;
const findProfile = db.users.findFirst as jest.Mock;

beforeEach(() => { findMany.mockReset(); findProfile.mockReset(); });

function mockProfile(studio: typeof base) {
  findProfile.mockResolvedValue({
    ...studio.users, status: 'ACTIVE', deletion_status: 'ACTIVE', studio_profiles: studio, user_metadata: [],
  });
}
function mockListings(studio: typeof base) {
  // Respect Prisma's selected fields; no DB connection or real listing is used.
  findMany.mockImplementation(async ({ select }) =>
    [Object.fromEntries(Object.keys(select).filter(key => key in studio)
      .map(key => [key, studio[key as keyof typeof studio]]))]);
}
async function profileOutput() {
  const response = await Profile(params);
  const children = Children.toArray(response.props.children) as ReactElement[];
  return {
    props: children[2]!.props.studio,
    schema: JSON.parse(children[0]!.props.dangerouslySetInnerHTML.__html),
  };
}

test('profile omits private street, directions and exact coordinates in public props and structured data', async () => {
  const privateStudio = { ...base, show_exact_location: false };
  mockProfile(privateStudio);
  const { props, schema } = await profileOutput();
  expect(props).toMatchObject({ ...area, full_address: '', abbreviated_address: null, location: 'London' });
  expect(props.owner.profile).toMatchObject({ show_address: false, show_directions: false });
  expect(schema).not.toHaveProperty('address');
  expect(schema).not.toHaveProperty('geo');
  expect(schema).not.toHaveProperty('hasMap');
  const serialized = JSON.stringify([props, schema, await generateMetadata(params)]);
  for (const hidden of [base.full_address, base.abbreviated_address, base.location, String(base.latitude), String(base.longitude)]) {
    expect(serialized).not.toContain(hidden);
  }
  expect(privateStudio.full_address).toBe(base.full_address);
});

test('public profile keeps explicitly shared location and honours separate address and directions switches', async () => {
  mockProfile(base);
  const { schema, props } = await profileOutput();
  expect(schema.address.streetAddress).toBe(base.full_address);
  expect(schema.hasMap).toBeDefined();
  expect(props.latitude).toBe(base.latitude);
  mockProfile({ ...base, show_address: false, show_directions: false });
  const hidden = await profileOutput();
  expect(hidden.props.full_address).toBe('');
  expect(hidden.schema).not.toHaveProperty('address');
  expect(hidden.schema).not.toHaveProperty('hasMap');
  expect(hidden.schema.geo.latitude).toBe(base.latitude);
});

test('public search returns the same approximate centre in cards, pins and fallback search origin', async () => {
  mockListings({ ...base, show_exact_location: false });
  const result = await search(route('/api/studios/search?location=London&radius=20'));
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  const json = await result.json();
  expect(json.studios).toEqual([expect.objectContaining(area)]);
  expect(json.mapMarkers).toEqual([expect.objectContaining(area)]);
  expect(json.searchCoordinates).toEqual({ lat: area.latitude, lng: area.longitude });
  expect(JSON.stringify(json)).not.toContain(String(base.latitude));
  expect(JSON.stringify(json)).not.toContain(String(base.longitude));
});

test('server-rendered browse data and location suggestions do not publish exact private points', async () => {
  mockListings({ ...base, show_exact_location: false });
  const { response } = await getPublicStudiosBrowsePage({ page: 1 });
  expect(response.mapMarkers).toEqual([expect.objectContaining(area)]);
  const result = await suggestions(route('/api/search/suggestions?q=london'));
  expect(result.status).toBe(200);
  expect((await result.json()).suggestions).toEqual([
    expect.objectContaining({ metadata: { coordinates: { lat: area.latitude, lng: area.longitude } } }),
  ]);
});

test('projection fails closed for absent settings or invalid coordinates and handles real zeroes', () => {
  expect(publicProfileLocation({ ...base, show_exact_location: undefined }))
    .toMatchObject({ ...area, full_address: '', show_directions: false });
  expect(publicMapPoint({ latitude: 0, longitude: 0, show_exact_location: true }))
    .toEqual({ latitude: 0, longitude: 0 });
  expect(publicMapPoint({ latitude: null, longitude: 1 }))
    .toEqual({ latitude: null, longitude: null });
});

test('username autocomplete drops saved location text and refreshes points after revocation', async () => {
  const findUsers = db.users.findMany as jest.Mock;
  const request = route('/api/search/users?q=studio-fixture');
  findUsers.mockResolvedValueOnce([{ ...base.users, studio_profiles: base }]);
  const exact = await userSuggestions(request);
  expect(exact.headers.get('cache-control')).toBe('no-store');
  expect((await exact.json()).users[0].coordinates).toEqual({ lat: base.latitude, lng: base.longitude });

  findUsers.mockResolvedValueOnce([{ ...base.users, studio_profiles: { ...base, city: '', show_exact_location: false } }]);
  const approximate = await userSuggestions(request);
  expect((await approximate.json()).users[0]).toMatchObject({
    location: null,
    coordinates: { lat: area.latitude, lng: area.longitude },
  });
});

test('home featured cards serialize only the public city, never saved location fields', async () => {
  findMany.mockResolvedValue([base]);
  const page = await Home();
  const children = Children.toArray(page.props.children) as ReactElement[];
  const card = children[1]!.props.featuredStudios[0];
  expect(card).toMatchObject({ city: 'London', address: 'London' });
  for (const field of ['full_address', 'abbreviated_address', 'latitude', 'longitude']) {
    expect(card).not.toHaveProperty(field);
  }
});

test('page-two markers honour a changed location setting without reusing a stale search response', async () => {
  const request = route('/api/studios/search?page=2');
  mockListings(base);
  const exact = await (await search(request)).json();
  expect(exact.mapMarkers[0].latitude).toBe(base.latitude);
  mockListings({ ...base, show_exact_location: false });
  const approximate = await (await search(request)).json();
  expect(approximate.mapMarkers).toEqual([expect.objectContaining(area)]);
  expect(JSON.stringify(approximate)).not.toContain(String(base.latitude));
});
