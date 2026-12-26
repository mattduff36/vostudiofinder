/** @jest-environment node */
import { formatPayment, paymentReport, settledStatuses, studioCounts, studioTypeReport } from '@/lib/admin/dashboard-report';

it('keeps profile visibility independent of active status', () => {
  expect(studioCounts([
    { status: 'ACTIVE', is_profile_visible: true, _count: 5 },
    { status: 'ACTIVE', is_profile_visible: false, _count: 3 },
    { status: 'DRAFT', is_profile_visible: true, _count: 1 },
  ])).toEqual({ totalStudios: 9, activeStudios: 8, activeVisible: 5, activeHidden: 3, visibleStudios: 6, hiddenStudios: 3 });
});

it('counts each profile once per type and once per exact multi-type combination', () => {
  const rows = [['VOICEOVER', 'HOME', 'HOME'], ['HOME', 'VOICEOVER'], ['VOICEOVER'], ['VO_COACH']]
    .flatMap((types, id) => types.map(studio_type => ({ studio_id: String(id), studio_type })));
  expect(studioTypeReport(rows)).toEqual({
    studioTypeStats: [{ name: 'Voiceover', count: 3 }, { name: 'Home', count: 2 }],
    studioTypeCombinationsStats: [{ name: 'Home & Voiceover', count: 2 }],
  });
});

it('uses the same 30 UTC dates for daily and recent totals and keeps currencies separate', () => {
  expect([...settledStatuses].sort()).toEqual(['PARTIALLY_REFUNDED', 'REFUNDED', 'SUCCEEDED']);
  const now = new Date('2026-03-01T00:02:00Z');
  const rows = [
    { currency: 'gbp', created_at: new Date('2026-01-30T23:59:59.999Z'), amount: 100, refunded_amount: 0 },
    { currency: 'GBP', created_at: new Date('2026-01-31T00:00:00Z'), amount: 501, refunded_amount: 501 },
    { currency: 'gbp', created_at: new Date('2026-03-01T00:01:00Z'), amount: 999, refunded_amount: 104 },
    { currency: 'gbp', created_at: now, amount: 1000, refunded_amount: 0 },
    { currency: 'usd', created_at: new Date('2026-02-28T12:00:00Z'), amount: 301, refunded_amount: 0 },
  ];
  const [gbp, usd] = paymentReport([
    { currency: 'gbp', _sum: { amount: 1099, refunded_amount: 104 } },
    { currency: 'GBP', _sum: { amount: 501, refunded_amount: 501 } },
    { currency: 'usd', _sum: { amount: 301, refunded_amount: 0 } },
  ], rows, now);
  expect(gbp.allTime).toEqual({ gross: 1600, refunds: 605, net: 995 });
  expect(gbp.recent).toEqual({ gross: 1500, refunds: 605, net: 895 });
  expect(gbp.trend).toHaveLength(30);
  expect(gbp.trend[0]).toMatchObject({ count: 1, net: 0, date: '2026-01-31' });
  expect(gbp.trend.at(-1)).toMatchObject({ count: 1, net: 895, date: '2026-03-01' });
  expect(gbp.trend.reduce((sum, row) => sum + row.net, 0)).toBe(gbp.recent.net);
  expect(usd.recent.net).toBe(301);
  expect(formatPayment(895, 'gbp')).toBe('£8.95');
  expect(formatPayment(1, 'GBP')).toBe('£0.01');
  expect(formatPayment(500, 'GBP')).toBe('£5.00');
});
