/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

const initial = process.env;
afterEach(() => { process.env = initial; });

it('allows normal authorisation on Dev 3 reads and denies live integrations and edits', async () => {
  process.env = { ...initial, VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'dev-3',
    NEXT_PUBLIC_REVIEW_BUILD: '1', VSF_REVIEW_READ_ONLY: '1' };
  const check = (path: string, method = 'GET') => proxy(new NextRequest('https://review.invalid' + path, { method }));
  for (const path of ['/api/faq', '/api/admin/studios', '/api/admin/payments', '/api/admin/emails/templates']) {
    expect((await check(path)).headers.get('x-middleware-next')).toBe('1');
    expect((await check(path, 'POST')).status).toBe(403);
  }
  for (const path of ['/api/stripe/webhook', '/api/cron/check-subscriptions', '/api/cloudinary/upload', '/api/admin/sync-sentry']) {
    expect((await check(path)).status).toBe(403);
  }
  expect((await check('/api/auth/callback/credentials', 'POST')).status).toBe(200);
  expect((await check('/api/consent', 'POST')).status).toBe(200);
  expect((await check('/api/auth/register', 'POST')).status).toBe(403);
  for (const path of ['/api/admin/emails/preview', '/api/admin/emails/users']) {
    expect((await check(path, 'POST')).headers.get('x-middleware-next')).toBe('1');
    expect((await check(path, 'DELETE')).status).toBe(403);
  }
  expect((await check('/api/admin/emails/send', 'POST')).status).toBe(403);
  expect((await check('/api/admin/emails/campaigns', 'POST')).status).toBe(403);
  process.env.VERCEL_GIT_COMMIT_REF = 'dev-2';
  expect((await check('/api/admin/emails/preview', 'POST')).status).toBe(403);
  expect((await check('/api/admin/studios')).status).toBe(403);
  process.env.NEXT_PUBLIC_REVIEW_BUILD = '';
  expect((await check('/')).status).toBe(503);
});
