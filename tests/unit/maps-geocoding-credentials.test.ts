/** @jest-environment node */
jest.mock('server-only', () => ({}), { virtual: true });

import { geocodeAddress as serverGeocode } from '@/lib/maps-server';
import { geocodeAddress as browserGeocode } from '@/lib/maps';

describe('Maps credential separation', () => {
  const env = process.env;
  const fetchMock = jest.fn();
  beforeEach(() => {
    process.env = { ...env, GOOGLE_MAPS_GEOCODING_API_KEY: 'test-private-key',
      NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: 'test-browser-key', GOOGLE_MAPS_API_KEY: 'test-legacy-key' };
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({
      status: 'OK', results: [{ geometry: { location: { lat: 53.68, lng: -1.50 } },
        formatted_address: 'Wakefield, UK', address_components: [] }],
    }) });
    jest.spyOn(globalThis, 'fetch').mockImplementation(fetchMock);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = env;
    jest.restoreAllMocks();
  });

  it('uses only the private key for typed server lookups', async () => {
    await expect(serverGeocode('Wakefield')).resolves.toMatchObject({ lat: 53.68 });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.searchParams.get('key')).toBe('test-private-key');
    expect(url.searchParams.get('address')).toBe('Wakefield');
  });

  it('never falls back to the browser or legacy key', async () => {
    delete process.env.GOOGLE_MAPS_GEOCODING_API_KEY;
    await expect(serverGeocode('Wakefield')).resolves.toBeNull();
    await expect(serverGeocode(' Leeds ')).resolves.toMatchObject({ lat: 53.8008 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses only the public key in the browser helper', async () => {
    await browserGeocode('Wakefield');
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('key')).toBe('test-browser-key');
  });

  it('does not retry a denied request or log the raw Google message', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({
      status: 'REQUEST_DENIED', error_message: 'provider secret text',
    }) });
    await expect(serverGeocode('Wakefield')).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith('[Geocoding] Provider status', 'REQUEST_DENIED');
    expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain('provider secret text');
  });

  it('does not log a failed request URL containing credentials', async () => {
    fetchMock.mockRejectedValue(new Error('URL includes test-private-key'));
    await expect(serverGeocode('Wakefield')).resolves.toBeNull();
    expect(console.warn).toHaveBeenCalledWith('[Geocoding] Request failed');
    expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain('test-private-key');
  });
});
