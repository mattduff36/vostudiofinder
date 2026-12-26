/** @jest-environment node */
import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { requireRole } from '@/lib/auth-guards';
import { GET as templates } from '@/app/api/admin/emails/templates/route';
import { GET as reservations } from '@/app/api/admin/reservations/route';
import { GET as studios } from '@/app/api/admin/studios/route';
import { exportWaitlistCsv, readWaitlist } from '@/app/admin/waitlist/queries';

jest.mock('next-auth', () => ({ getServerSession: async () => ({ user: { id: 'admin', role: 'ADMIN' } }) }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/auth-guards', () => ({ requireRole: jest.fn() }));
jest.mock('@/lib/db', () => ({ db: {
  email_templates: { findMany: jest.fn() },
  studio_profiles: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
  users: { count: jest.fn(async () => 51), findMany: jest.fn(async () => []) },
  waitlist: { count: jest.fn(async () => 101), findMany: jest.fn(async () => []) },
  $transaction: jest.fn(),
} }));
jest.mock('@/lib/admin/studios/summary', () => ({ ADMIN_STUDIO_SELECT: {}, serializeAdminStudio: jest.fn(), studioListEnforcementInput: jest.fn() }));
jest.mock('@/lib/admin/studios/admin-details', () => ({ addAdminStudioDetails: async () => [] }));
jest.mock('@/lib/subscriptions/enforcement', () => ({ computeEnforcementDecisions: jest.fn(), applyEnforcementDecisions: jest.fn() }));

beforeEach(() => jest.clearAllMocks());

it('omits an invalid stored override, never substitutes the default, and preserves healthy templates', async () => {
  jest.mocked(db.email_templates.findMany).mockResolvedValueOnce([
    { key: 'email-verification', body_paragraphs: 'invalid content' },
  ] as never);
  const response = await templates();
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.invalidTemplateKeys).toEqual(['email-verification']);
  expect(result.templates.length).toBeGreaterThan(0);
  expect(result.templates).not.toContainEqual(expect.objectContaining({ key: 'email-verification' }));
  expect(JSON.stringify(result)).not.toContain('invalid content');
});

it('does not treat a template store outage as a successful partial list', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    jest.mocked(db.email_templates.findMany).mockRejectedValueOnce(new Error('fixture outage'));
    const response = await templates();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Failed to fetch templates' });
  } finally { log.mockRestore(); }
});

it.each(['verified', 'featured'])('filters %s studios before pagination and count', async filter => {
  jest.mocked(db.$transaction).mockImplementationOnce(async work => work(db));
  const response = await studios(new NextRequest(`http://localhost/api/admin/studios?filter=${filter}&status=ACTIVE&offset=80&limit=80`));
  expect(response.status).toBe(200);
  const where = { status: 'ACTIVE', [`is_${filter}`]: true };
  expect(db.studio_profiles.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where, skip: 80, take: 80 }));
  expect(db.studio_profiles.count).toHaveBeenCalledWith({ where });
});

it('bounds reservation reads, applies search and status before paging and clamps a removed last page', async () => {
  const response = await reservations(new NextRequest('http://localhost/api/admin/reservations?search=fixture&status=EXPIRED&page=3'));
  expect((await response.json()).pagination).toEqual({ total: 51, page: 2, totalPages: 2 });
  expect(db.users.findMany).toHaveBeenCalledWith(expect.objectContaining({
    skip: 50, take: 50, where: { status: 'EXPIRED', OR: [
      { email: { contains: 'fixture', mode: 'insensitive' } }, { username: { contains: 'fixture', mode: 'insensitive' } },
    ] },
  }));
  expect((await reservations(new NextRequest('http://localhost/api/admin/reservations?page=0'))).status).toBe(400);
});

it('bounds waitlist search by name/email, but exports all rows with CSV escaping', async () => {
  const result = await readWaitlist({ page: 2, type: 'FEATURED', search: 'a_b' });
  expect(result.pagination).toEqual({ page: 2, total: 101, totalPages: 3 });
  expect(db.waitlist.findMany).toHaveBeenCalledWith({
    skip: 50, take: 50, orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    where: { type: 'FEATURED', OR: [
      { name: { contains: 'a\\_b', mode: 'insensitive' } }, { email: { contains: 'a\\_b', mode: 'insensitive' } },
    ] },
  });
  jest.mocked(db.waitlist.findMany).mockResolvedValueOnce([
    { id: 'a', name: '=1,2', type: 'GENERAL', email: 'a@example.invalid', created_at: new Date(0) },
  ]);
  expect(await exportWaitlistCsv()).toBe('"Name","Email","Joined Date"\r\n"\'=1,2","a@example.invalid","1970-01-01T00:00:00.000Z"');
  expect(db.waitlist.findMany).toHaveBeenLastCalledWith({
    orderBy: [{ created_at: 'desc' }, { id: 'asc' }], select: { name: true, email: true, created_at: true },
  });
});

it('requires admin access on both waitlist server functions before reading', async () => {
  jest.mocked(requireRole).mockRejectedValue(new Error('denied'));
  await expect(readWaitlist({ search: '', page: 1, type: 'ALL' })).rejects.toThrow('denied');
  await expect(exportWaitlistCsv()).rejects.toThrow('denied');
  expect(requireRole).toHaveBeenCalledWith('ADMIN');
  expect(requireRole).toHaveBeenCalledTimes(2);
  expect(db.waitlist.findMany).not.toHaveBeenCalled();
  expect(db.waitlist.count).not.toHaveBeenCalled();
});
