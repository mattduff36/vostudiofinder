import { utcDate, utcDates } from '@/lib/analytics/ranges';
import { formatStudioTypeLabel } from '@/lib/utils/studio-types';

const reportTypes = ['HOME', 'PODCAST', 'RECORDING', 'VOICEOVER'];

export function studioTypeReport(rows: Array<{ studio_id: string; studio_type: string }>) {
  const studios = new Map<string, Set<string>>();
  for (const { studio_id, studio_type } of rows) {
    if (!reportTypes.includes(studio_type)) continue;
    const types = studios.get(studio_id) ?? new Set<string>();
    types.add(studio_type);
    studios.set(studio_id, types);
  }
  const individual = new Map<string, number>();
  const combinations = new Map<string, number>();
  for (const types of studios.values()) {
    const labels = reportTypes.filter(type => types.has(type)).map(formatStudioTypeLabel);
    for (const label of labels) individual.set(label, (individual.get(label) ?? 0) + 1);
    if (labels.length > 1) {
      const key = labels.join(' & ');
      combinations.set(key, (combinations.get(key) ?? 0) + 1);
    }
  }
  const ranked = (counts: Map<string, number>) => Array.from(counts, ([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { studioTypeStats: ranked(individual), studioTypeCombinationsStats: ranked(combinations) };
}

export function studioCounts(groups: Array<{ status: string; is_profile_visible: boolean; _count: number }>) {
  let totalStudios = 0, activeStudios = 0, visibleStudios = 0, activeVisible = 0;
  for (const group of groups) {
    totalStudios += group._count;
    if (group.status === 'ACTIVE') activeStudios += group._count;
    if (group.status === 'ACTIVE' && group.is_profile_visible) activeVisible += group._count;
    if (group.is_profile_visible) visibleStudios += group._count;
  }
  return { totalStudios, activeStudios, activeVisible, activeHidden: activeStudios - activeVisible, visibleStudios, hiddenStudios: totalStudios - visibleStudios };
}

export const settledStatuses = ['SUCCEEDED', 'REFUNDED', 'PARTIALLY_REFUNDED'] as const;

function totals() {
  return { gross: 0, refunds: 0, net: 0 };
}

function addPayment(target: ReturnType<typeof totals>, amount: number, refunded: number) {
  target.gross += amount;
  target.refunds += refunded;
  target.net += amount - refunded;
}

interface PaymentGroup {
  currency: string;
  _sum: { amount: number | null; refunded_amount: number | null };
}

interface PaymentRow {
  currency: string;
  created_at: Date;
  amount: number;
  refunded_amount: number;
}

export function paymentReport(groups: PaymentGroup[], payments: PaymentRow[], now: Date) {
  const dates = utcDates(30, now);
  const create = (currency: string) => ({
    currency, allTime: totals(), recent: totals(),
    trend: dates.map(date => ({ date, count: 0, ...totals() })),
  });
  const reports = new Map<string, ReturnType<typeof create>>();
  function getReport(code: string) {
    const currency = code.toUpperCase();
    const report = reports.get(currency) ?? create(currency);
    reports.set(currency, report);
    return report;
  }
  for (const { currency, _sum } of groups) {
    addPayment(getReport(currency).allTime, _sum.amount ?? 0, _sum.refunded_amount ?? 0);
  }
  for (const payment of payments) {
    const index = dates.indexOf(utcDate(payment.created_at));
    if (index < 0 || payment.created_at >= now) continue;
    const report = getReport(payment.currency);
    const day = report.trend[index]!;
    day.count++;
    addPayment(day, payment.amount, payment.refunded_amount);
    addPayment(report.recent, payment.amount, payment.refunded_amount);
  }
  return [...reports.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export type PaymentReport = ReturnType<typeof paymentReport>[number];

export function formatPayment(amount: number, currency: string) {
  if (!/^[a-z]{3}$/i.test(currency)) return `${amount} minor units (${currency || 'unknown currency'})`;
  const formatter = new Intl.NumberFormat('en-GB', { style: 'currency', currency });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(amount / 10 ** digits);
}
