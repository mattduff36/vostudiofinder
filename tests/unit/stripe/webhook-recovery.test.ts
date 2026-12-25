/** @jest-environment node */
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/stripe/webhook/route';
import { db } from '@/lib/db';
import { stripe } from '@/lib/stripe';
import { sendTemplatedEmail } from '@/lib/email/send-templated';
import { performDowngrade } from '@/lib/subscriptions/downgrade';
import { ingestRefundEvent } from '@/lib/payments/refunds/service';

jest.mock('@/lib/stripe', () => ({ stripe: {
  webhooks: { constructEvent: jest.fn() }, checkout: { sessions: { retrieve: jest.fn() } },
  subscriptions: { retrieve: jest.fn(), update: jest.fn() }, invoices: { retrieve: jest.fn() },
  paymentIntents: { retrieve: jest.fn() }, coupons: { retrieve: jest.fn() },
} }));
jest.mock('@/lib/email/send-templated', () => ({ sendTemplatedEmail: jest.fn() }));
jest.mock('@/lib/subscriptions/downgrade', () => ({ performDowngrade: jest.fn() }));
jest.mock('@/lib/payments/refunds/service', () => ({
  isRefundEvent: (type: string) => type === 'refund.created', ingestRefundEvent: jest.fn(),
}));
jest.mock('@/lib/db', () => ({ db: {
  $transaction: jest.fn(), $queryRaw: jest.fn(), $executeRaw: jest.fn(),
  stripe_webhook_events: {
    createMany: jest.fn(), updateManyAndReturn: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn(),
  },
  users: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
  subscriptions: { findUnique: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
  payments: { findUniqueOrThrow: jest.fn(), findUnique: jest.fn(), update: jest.fn(), upsert: jest.fn(),
    createMany: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
  studio_profiles: { findUnique: jest.fn(), count: jest.fn(), update: jest.fn(), upsert: jest.fn() },
  payment_benefit_grants: { findUnique: jest.fn(), findFirst: jest.fn(), upsert: jest.fn() },
  user_metadata: { upsert: jest.fn() },
} }));

const database = db as any;
const provider = stripe as any;
const receipts = database.stripe_webhook_events;
const now = new Date('2026-12-25T12:00:00Z');
const future = new Date('2027-12-25T12:00:00Z');
const customer = { deletion_status: 'ACTIVE', email_verified: true, updated_at: now };
const intent = { id: 'pi_fixture', currency: 'gbp', amount: 3000, status: 'succeeded' };
const checkout = {
  id: 'cs_fixture', mode: 'payment', created: now.getTime() / 1000, payment_status: 'paid',
  metadata: { purpose: 'membership', user_id: 'owner', user_email: 'fixture@example.invalid' },
};
const deletion = { id: 'sub_fixture', current_period_end: future.getTime() / 1000 };
const target = { id: 'local', user_id: 'owner', status: 'ACTIVE', current_period_end: future,
  created_at: new Date('2026-12-01'), updated_at: now, users: customer };
let payment: any;
let subscription: any;
let receipt: any;
let log: jest.SpyInstance;

function deliver(type = 'customer.subscription.deleted', object: object = deletion, id = 'evt_fixture', signature = 'fixture') {
  return POST(new NextRequest('https://example.invalid/api/stripe/webhook', {
    method: 'POST', headers: { 'stripe-signature': signature }, body: JSON.stringify({ id, type, data: { object } }),
  }));
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers().setSystemTime(now);
  process.env.STRIPE_WEBHOOK_SECRET = 'synthetic';
  process.env.REFUND_LIFECYCLE_ENABLED = 'false';
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  provider.webhooks.constructEvent.mockImplementation((body: string) => JSON.parse(body));
  provider.checkout.sessions.retrieve.mockResolvedValue({ payment_intent: intent });
  receipt = null;
  payment = null;
  subscription = { ...target };
  // Model conditional writes synchronously. This exercises interleavings and
  // Prisma predicates, not database locking or transaction isolation.
  receipts.createMany.mockImplementation(({ data: [row], skipDuplicates }: any) => {
    if (receipt?.stripe_event_id === row.stripe_event_id && skipDuplicates) return { count: 0 };
    receipt = { error: null, processed_at: null, ...row };
    return { count: 1 };
  });
  receipts.updateManyAndReturn.mockImplementation(({ where, data }: any) => {
    if (receipt.processed !== where.processed || receipt.type !== where.type ||
        !where.OR.some((condition: any) =>
          condition.error ? receipt.error !== condition.error.not :
            condition.last_attempt_at === null ? !receipt.last_attempt_at && receipt.created_at <= condition.created_at.lte :
              receipt.last_attempt_at && receipt.last_attempt_at <= condition.last_attempt_at.lte)) return [];
    receipt = { ...receipt, ...data, attempt_count: receipt.attempt_count + data.attempt_count.increment };
    return [{ attempt_count: receipt.attempt_count }];
  });
  receipts.findUniqueOrThrow.mockImplementation(() => ({ ...receipt }));
  receipts.updateMany.mockImplementation(({ where, data }: any) => {
    if (!Object.entries(where).every(([key, value]) => receipt[key] === value)) return { count: 0 };
    Object.assign(receipt, data);
    return { count: 1 };
  });
  database.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(database));
  database.users.findUnique.mockResolvedValue(customer);
  database.users.findUniqueOrThrow.mockResolvedValue(customer);
  database.subscriptions.findUnique.mockImplementation(() => subscription && { ...subscription });
  database.subscriptions.findFirst.mockImplementation(() => subscription && { ...subscription });
  database.subscriptions.updateMany.mockImplementation(({ data }: any) => {
    Object.assign(subscription, data);
    return { count: 1 };
  });
  database.subscriptions.create.mockImplementation(({ data }: any) => (subscription = data));
  database.subscriptions.update.mockImplementation(({ data }: any) => Object.assign(subscription, data));
  database.payments.upsert.mockImplementation(({ create }: any) => payment ??= create);
  database.payments.create.mockImplementation(({ data }: any) => (payment = data));
  database.payments.findUniqueOrThrow.mockImplementation(() => ({ refunded_amount: 0, ...payment }));
  database.payments.findUnique.mockImplementation(() => payment);
  database.payments.update.mockImplementation(({ data }: any) => Object.assign(payment, data));
  jest.mocked(performDowngrade).mockResolvedValue({ downgraded: false });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.REFUND_LIFECYCLE_ENABLED;
});

it('requires the raw signed request before touching any receipt and does not log verification errors', async () => {
  const unsigned = await deliver(undefined, undefined, undefined, '');
  expect(unsigned.status).toBe(400);
  provider.webhooks.constructEvent.mockImplementationOnce(() => { throw new Error('sensitive provider body'); });
  expect((await deliver()).status).toBe(400);
  expect(provider.webhooks.constructEvent).toHaveBeenCalledWith(expect.stringContaining('sub_fixture'), 'fixture', 'synthetic');
  expect(receipts.createMany).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

it('leaves paused refund receipts and reconciliation to the refund lifecycle', async () => {
  jest.mocked(ingestRefundEvent).mockResolvedValueOnce({ pending: true });
  const response = await deliver('refund.created', { id: 're_fixture' });
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ received: true, reconciliation_pending: true });
  expect(receipts.createMany).not.toHaveBeenCalled();
});

it.each(['false', 'true'])('retries a failed deletion without rewriting cancellation (lifecycle %s)', async flag => {
  process.env.REFUND_LIFECYCLE_ENABLED = flag;
  jest.mocked(performDowngrade).mockResolvedValueOnce({ downgraded: false, error: 'private fixture@example.invalid' });
  expect((await deliver()).status).toBe(500);
  expect(receipt).toMatchObject({ processed: false, processed_at: null, error: 'WEBHOOK_PROCESSING_FAILED', attempt_count: 1 });
  expect(JSON.stringify(log.mock.calls)).not.toContain('fixture@example.invalid');
  expect((await deliver()).status).toBe(200);
  expect(receipt).toMatchObject({ processed: true, processed_at: now, error: null, attempt_count: 2 });
  expect(await (await deliver()).json()).toEqual({ received: true, skipped: true });
  expect(database.subscriptions.updateMany).toHaveBeenCalledTimes(1);
  expect(performDowngrade).toHaveBeenCalledTimes(2);
});

it('does not cancel a newer extension on the same subscription', async () => {
  subscription.current_period_end = new Date('2028-01-01');
  expect((await deliver()).status).toBe(200);
  expect(database.subscriptions.updateMany).not.toHaveBeenCalled();
  expect(performDowngrade).not.toHaveBeenCalled();
});

it('preserves a one-time renewal between a cancellation and a retry with no Stripe period', async () => {
  jest.mocked(performDowngrade).mockResolvedValueOnce({ downgraded: false, error: 'transient' });
  const send = () => deliver('customer.subscription.deleted', { id: 'sub_fixture' });
  expect((await send()).status).toBe(500);
  Object.assign(subscription, { status: 'ACTIVE', current_period_end: future });
  expect((await send()).status).toBe(200);
  expect(subscription.status).toBe('ACTIVE');
  expect(subscription.current_period_end).toEqual(future);
  expect(performDowngrade).toHaveBeenCalledTimes(1);
});

it.each(['first', 'failed', 'stale', 'legacy'])('admits one concurrent worker on %s delivery', async state => {
  if (state !== 'first') {
    const old = new Date(now.getTime() - 600_000);
    receipt = { stripe_event_id: 'evt_fixture', type: 'customer.subscription.deleted', processed: false, created_at: old,
      last_attempt_at: state === 'legacy' ? null : state === 'failed' ? now : old, attempt_count: 1,
      error: state === 'failed' ? 'old failure' : null };
  }
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => {
    jest.mocked(performDowngrade).mockImplementationOnce(async () => {
      resolve(); await pending; return { downgraded: false };
    });
  });
  const first = deliver();
  const second = deliver();
  await started;
  expect((await Promise.race([first, second])).status).toBe(503);
  release();
  expect((await Promise.all([first, second])).map(r => r.status).sort()).toEqual([200, 503]);
  expect(performDowngrade).toHaveBeenCalledTimes(1);
  expect(receipt.attempt_count).toBe(state === 'first' ? 1 : 2);
});

it('fences a stalled worker after its replacement has settled the receipt', async () => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => {
    jest.mocked(performDowngrade).mockImplementationOnce(async () => {
      resolve(); await pending; return { downgraded: false, error: 'late failure' };
    });
  });
  const first = deliver();
  await started;
  jest.advanceTimersByTime(600_000);
  expect((await deliver()).status).toBe(200);
  release();
  expect((await first).status).toBe(500);
  expect(receipt).toMatchObject({ attempt_count: 2, processed: true, error: null });
});

it.each(['false', 'true'])('recovers after payment persistence and sends one confirmation (lifecycle %s)', async flag => {
  process.env.REFUND_LIFECYCLE_ENABLED = flag;
  subscription = null;
  database.subscriptions.create.mockRejectedValueOnce(new Error('private storage error'));
  const send = (id?: string) => deliver('checkout.session.completed', checkout, id);
  expect((await send()).status).toBe(500);
  expect(payment.metadata.webhook_fulfillment).toBe('pending');
  expect(sendTemplatedEmail).not.toHaveBeenCalled();
  expect((await send()).status).toBe(200);
  expect(payment.metadata.webhook_fulfillment).toBe('applied');
  expect((await send('evt_other')).status).toBe(200);
  expect(database.users.update).toHaveBeenCalledTimes(1);
  expect(database.user_metadata.upsert).toHaveBeenCalledTimes(1);
  expect(database.payment_benefit_grants.upsert).toHaveBeenCalledTimes(flag === 'true' ? 1 : 0);
  expect(sendTemplatedEmail).toHaveBeenCalledTimes(1);
  expect(sendTemplatedEmail).toHaveBeenCalledWith(expect.objectContaining({ templateKey: 'payment-success' }));
});

it('does not acknowledge failed finalization or extend a renewal twice on retry', async () => {
  receipts.updateMany.mockRejectedValueOnce(new Error('write failed'));
  const send = () => deliver('checkout.session.completed', {
    ...checkout, metadata: { ...checkout.metadata, purpose: 'membership_renewal', renewal_type: 'early' },
  });
  expect((await send()).status).toBe(500);
  expect((await send()).status).toBe(200);
  expect(database.subscriptions.update).toHaveBeenCalledTimes(1);
  expect(subscription.current_period_end.getTime()).toBe(future.getTime() + 395 * 86_400_000);
  expect(sendTemplatedEmail).toHaveBeenCalledTimes(1);
});

it.each(['membership', 'membership_renewal'])('does not redirect a delayed %s onto a newer subscription', async purpose => {
  subscription.created_at = new Date(now.getTime() + 60_000);
  const session = { ...checkout, metadata: { ...checkout.metadata, purpose, renewal_type: 'standard' } };
  expect((await deliver('checkout.session.completed', session)).status).toBe(500);
  expect(payment.metadata.webhook_fulfillment).toBe('pending');
  expect(database.subscriptions.create).not.toHaveBeenCalled();
  expect(database.subscriptions.update).not.toHaveBeenCalled();
  expect(sendTemplatedEmail).not.toHaveBeenCalled();
});

it('does not grant a second zero-price coupon period on another event ID', async () => {
  subscription = null;
  provider.checkout.sessions.retrieve.mockResolvedValue({ payment_intent: null, amount_total: 0,
    total_details: { breakdown: { discounts: [{ discount: { source: { coupon: { id: 'fixture' } } } }] } } });
  provider.coupons.retrieve.mockResolvedValue({ metadata: { membership_months: '6' } });
  for (const id of ['evt_first', 'evt_second']) expect((await deliver('checkout.session.completed', checkout, id)).status).toBe(200);
  expect(database.subscriptions.create).toHaveBeenCalledTimes(1);
  // Membership months use calendar time, including local daylight saving.
  const expected = new Date(now);
  expected.setMonth(expected.getMonth() + 6);
  expect(subscription.current_period_end).toEqual(expected);
  expect(database.user_metadata.upsert).not.toHaveBeenCalled();
  expect(sendTemplatedEmail).not.toHaveBeenCalled();
});

it('records unverified payment once without granting access on a later replay', async () => {
  database.users.findUnique.mockResolvedValueOnce({ ...customer, email_verified: false });
  for (const id of ['evt_first', 'evt_second']) expect((await deliver('checkout.session.completed', checkout, id)).status).toBe(200);
  expect(payment.metadata.verification_bypass_detected).toBe(true);
  expect(database.subscriptions.create).not.toHaveBeenCalled();
  expect(sendTemplatedEmail).not.toHaveBeenCalled();
});

it('rechecks Featured capacity on retry and preserves a longer existing placement', async () => {
  database.studio_profiles.findUnique.mockResolvedValue({ user_id: 'owner', is_featured: true, featured_until: future });
  database.studio_profiles.count.mockResolvedValueOnce(6).mockResolvedValue(5);
  const send = (id?: string) => deliver('checkout.session.completed', {
    ...checkout, metadata: { ...checkout.metadata, purpose: 'featured_upgrade', studio_id: 'studio' },
  }, id);
  expect((await send()).status).toBe(500);
  expect((await send()).status).toBe(200);
  expect((await send('evt_other')).status).toBe(200);
  expect(database.studio_profiles.update).toHaveBeenCalledTimes(1);
  expect(database.studio_profiles.update.mock.calls[0][0].data.featured_until).toEqual(future);
  expect(sendTemplatedEmail).toHaveBeenCalledTimes(1);
});

it('does not project an older subscription update onto the latest membership', async () => {
  database.subscriptions.findFirst.mockResolvedValue({ ...target, id: 'newer' });
  provider.subscriptions.retrieve.mockResolvedValue({ ...deletion, cancel_at_period_end: true });
  expect((await deliver('customer.subscription.updated')).status).toBe(200);
  expect(database.users.update).not.toHaveBeenCalled();
  expect(database.subscriptions.update).not.toHaveBeenCalled();
});

it('retries a renewal mapping failure, reads the current Stripe interval and skips a settled replay', async () => {
  const send = () => deliver('invoice.payment_succeeded', {
    id: 'in_fixture', billing_reason: 'subscription_cycle', parent: { subscription_details: { subscription: deletion.id } },
  });
  database.subscriptions.findUnique.mockResolvedValueOnce(null);
  provider.subscriptions.retrieve.mockResolvedValue({
    id: deletion.id, status: 'active', items: { data: [{
      current_period_start: future.getTime() / 1000, current_period_end: future.getTime() / 1000 + 365 * 86400,
    }] },
  });
  expect((await send()).status).toBe(500);
  expect((await send()).status).toBe(200);
  expect(await (await send()).json()).toEqual({ received: true, skipped: true });
  expect(database.subscriptions.update).toHaveBeenCalledTimes(1);
  expect(subscription.current_period_end.getTime()).toBe(future.getTime() + 365 * 86_400_000);
  expect(database.users.update.mock.calls[0][0].data.membership_tier).toBe('PREMIUM');
});

it('counts one failure across charge and intent events and restricts updates to pending payments', async () => {
  const failed = { ...intent, metadata: checkout.metadata, status: 'requires_payment_method' };
  database.payments.createMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
  provider.paymentIntents.retrieve.mockResolvedValue(failed);
  expect((await deliver('payment_intent.payment_failed', failed)).status).toBe(200);
  expect((await deliver('charge.failed', { payment_intent: intent.id }, 'evt_charge')).status).toBe(200);
  expect(database.users.update).toHaveBeenCalledTimes(1);
  expect(database.users.update.mock.calls[0][0].data.payment_retry_count).toEqual({ increment: 1 });
  expect(database.payments.updateMany.mock.calls[0][0].where).toMatchObject({
    stripe_payment_intent_id: intent.id, status: 'PENDING', refunded_amount: 0,
  });
});

it('keeps an unmarked historical payment retryable for review rather than granting again', async () => {
  payment = { user_id: 'owner', stripe_checkout_session_id: checkout.id, stripe_payment_intent_id: intent.id,
    metadata: checkout.metadata, status: 'SUCCEEDED', id: 'legacy' };
  expect((await deliver('checkout.session.completed', checkout)).status).toBe(500);
  expect(receipt.processed).toBe(false);
  expect(database.subscriptions.create).not.toHaveBeenCalled();
  expect(sendTemplatedEmail).not.toHaveBeenCalled();
});

it('recovers subscription checkout without reissuing an accepted provider change or reapplying a later billing choice', async () => {
  subscription = null;
  const sub = { ...deletion, latest_invoice: 'in_fixture', status: 'active', cancel_at_period_end: false };
  provider.subscriptions.retrieve.mockImplementation(() => ({ ...sub }));
  provider.subscriptions.update.mockImplementation(() => { sub.cancel_at_period_end = true; throw new Error('response lost'); });
  provider.invoices.retrieve.mockResolvedValue({ status: 'paid', amount_paid: 3000, currency: 'gbp' });
  const send = (id?: string) => deliver('checkout.session.completed', {
    ...checkout, mode: 'subscription', subscription: sub.id, invoice: sub.latest_invoice,
  }, id);
  expect((await send()).status).toBe(500);
  expect((await send()).status).toBe(200);
  sub.cancel_at_period_end = false;
  expect((await send('evt_other')).status).toBe(200);
  expect(provider.subscriptions.update).toHaveBeenCalledTimes(1);
  expect(provider.subscriptions.update.mock.calls[0][2]).toEqual({ idempotencyKey: 'checkout-renewal/cs_fixture' });
  expect(database.payments.create).toHaveBeenCalledTimes(1);
  expect(database.subscriptions.create).toHaveBeenCalledTimes(1);
  expect(database.users.update).toHaveBeenCalledTimes(1);
});
