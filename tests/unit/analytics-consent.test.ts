/** @jest-environment node */
import { POST } from '@/app/api/track/route';
import { db } from '@/lib/db';
import { cookies } from 'next/headers';

jest.mock('@/lib/db', () => ({ db: { page_views: { create: jest.fn() } } }));
jest.mock('next/headers', () => ({ cookies: jest.fn(), headers: async () => new Headers() }));
const request = () => new Request('https://example.com/api/track', {
  method: 'POST', body: JSON.stringify({ path: '/studios?x=private', referrer: 'https://example.com/auth?email=test' }),
});
beforeEach(() => jest.clearAllMocks());
it.each([undefined, 'decline', 'necessary', 'unknown'])('discards page visits with %s', async value => {
  (cookies as jest.Mock).mockResolvedValue({ get: () => ({ value }) });
  expect((await POST(request())).status).toBe(204);
  expect(db.page_views.create).not.toHaveBeenCalled();
});
it('records only path and origin with consent', async () => {
  (cookies as jest.Mock).mockResolvedValue({ get: () => ({ value: 'all' }) });
  expect((await POST(request())).status).toBe(200);
  expect(db.page_views.create).toHaveBeenCalledWith({data: expect.objectContaining({
    path: '/studios', referrer: 'https://example.com',
  })});
});
