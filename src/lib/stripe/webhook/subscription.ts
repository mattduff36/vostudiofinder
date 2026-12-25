import { randomUUID } from 'crypto';
import type Stripe from 'stripe';
import { db } from '@/lib/db';
import { stripe } from '@/lib/stripe';
import { canReplayProviderRequest, refundLifecycleEnabled } from '@/lib/payments/refunds/contracts';
import { subscriptionPeriod } from '@/lib/payments/refunds/eligibility';
import { metadataRecord, providerId } from '@/lib/payments/refunds/identity';
import { ensurePurchasedStudio, lockPurchaser, recordRecurringInvoice, supersedingMembership } from '@/lib/payments/purchased-benefits';
import { initializeCheckoutBilling } from '@/lib/payments/subscription-checkout-billing';
import { unlockVoiceover } from './payment';

// Older Stripe event versions expose the interval on the subscription itself.
export function periodOf(subscription: Stripe.Subscription & { current_period_start?: number; current_period_end?: number }) {
  if (subscription.current_period_end) return {
    start: subscription.current_period_start ? new Date(subscription.current_period_start * 1000) : null,
    end: new Date(subscription.current_period_end * 1000),
  };
  return subscription.items?.data ? subscriptionPeriod(subscription) : null;
}

export async function completeSubscription(session: Stripe.Checkout.Session) {
  const { user_id: userId, purpose, auto_renew } = session.metadata ?? {};
  if (purpose !== 'membership' && purpose !== 'membership_upgrade' && purpose !== 'switch_to_subscription') return;
  const subscriptionId = providerId(session.subscription);
  const invoiceId = providerId(session.invoice);
  if (!userId || !subscriptionId || !invoiceId) throw new Error('Subscription checkout identity missing');
  const checkoutCreatedAt = new Date(session.created * 1000);
  const wantsRenewal = auto_renew === 'true';
  const ledger = refundLifecycleEnabled();
  if (!ledger) {
    const payment = await db.payments.findUnique({ where: { stripe_checkout_session_id: session.id } });
    if (payment) {
      if (payment.user_id !== userId || metadataRecord(payment.metadata).subscription_id !== subscriptionId) {
        throw new Error('Subscription checkout identity changed');
      }
      return;
    }
  }
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (ledger) {
    const purchase = await recordRecurringInvoice(invoiceId, subscription, userId, session);
    await initializeCheckoutBilling({
      userId, checkoutId: session.id, checkoutCreatedAt, invoiceId, subscriptionId, wantsRenewal, periodEnd: purchase.periodEnd,
    });
    await unlockVoiceover(db, userId, new Date());
    return;
  }

  // Never repeat the original billing choice on a mapped subscription, or use
  // a later renewal invoice to repair an old checkout.
  const period = periodOf(subscription);
  if (!period || subscription.status === 'canceled' || providerId(subscription.latest_invoice) !== invoiceId ||
      !canReplayProviderRequest(checkoutCreatedAt)) throw new Error('Subscription checkout requires review');
  const invoice = await stripe.invoices.retrieve(invoiceId, { expand: ['payments'] });
  const legacy = invoice as Stripe.Invoice & { payment_intent?: string | Stripe.PaymentIntent };
  const intentId = providerId(invoice.payments?.data.find(p => p.status === 'paid')?.payment.payment_intent)
    ?? providerId(legacy.payment_intent);
  const intent = intentId ? await stripe.paymentIntents.retrieve(intentId) : null;
  if (invoice.status !== 'paid') throw new Error('Subscription invoice not paid');
  const where = { stripe_subscription_id: subscriptionId };
  const existing = await db.subscriptions.findUnique({ where });
  if (existing && existing.user_id !== userId) throw new Error('Subscription owner changed');
  const newerPurchase = supersedingMembership(userId, checkoutCreatedAt, period.end);
  if (!existing && (period.end <= new Date() || await db.subscriptions.findFirst({ where: newerPurchase, select: { id: true } }))) {
    throw new Error('Superseded checkout requires review');
  }
  const owner = await db.users.findUniqueOrThrow({ where: { id: userId }, select: {
    updated_at: true, deletion_status: true, deletion_scheduled_for: true, deletion_requested_at: true,
  } });
  if (owner.deletion_status !== 'ACTIVE' || owner.deletion_requested_at || owner.deletion_scheduled_for) {
    throw new Error('Subscription owner requires review');
  }
  if (!existing && subscription.cancel_at_period_end !== !wantsRenewal) {
    if (wantsRenewal) throw new Error('Later cancellation requires review');
    await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true }, {
      idempotencyKey: `checkout-renewal/${session.id}`,
    });
    const current = await stripe.subscriptions.retrieve(subscriptionId);
    if (!current.cancel_at_period_end || current.status === 'canceled' || providerId(current.latest_invoice) !== invoiceId ||
        periodOf(current)?.end.getTime() !== period.end.getTime()) throw new Error('Subscription billing context changed');
  }
  await db.$transaction(async tx => {
    const user = await lockPurchaser(tx, userId);
    if (await tx.payments.findUnique({ where: { stripe_checkout_session_id: session.id } })) return;
    const mapped = await tx.subscriptions.findUnique({ where });
    if (existing?.id !== mapped?.id || user.updated_at.getTime() !== owner.updated_at.getTime()) {
      throw new Error('Checkout context changed');
    }
    const now = new Date();
    await tx.payments.create({ data: {
      id: randomUUID(), user_id: userId, stripe_checkout_session_id: session.id, stripe_payment_intent_id: intentId,
      stripe_charge_id: providerId(intent?.latest_charge), amount: invoice.amount_paid, currency: invoice.currency,
      status: 'SUCCEEDED', metadata: { ...session.metadata, subscription_id: subscriptionId, stripe_invoice_id: invoiceId },
      updated_at: now,
    } });
    if (mapped) return; // Repair a missing payment only, not today's entitlement or renewal choice.
    const newer = await tx.subscriptions.findFirst({ where: newerPurchase, select: { id: true } });
    if (newer || period.end <= now) throw new Error('Superseded checkout requires review');
    await tx.subscriptions.create({ data: {
      id: randomUUID(), user_id: userId, stripe_subscription_id: subscriptionId, stripe_customer_id: providerId(subscription.customer),
      status: 'ACTIVE', payment_method: 'STRIPE', current_period_start: period.start ?? now, current_period_end: period.end, updated_at: now,
    } });
    await tx.users.update({ where: { id: userId }, data: {
      status: 'ACTIVE', membership_tier: 'PREMIUM', auto_renew: wantsRenewal, updated_at: now,
    } });
    await ensurePurchasedStudio(tx, userId, now);
    await unlockVoiceover(tx, userId, now);
  });
}

export async function syncSubscription(subscriptionId: string, renewalInvoiceId?: string) {
  const target = await db.subscriptions.findUnique({
    where: { stripe_subscription_id: subscriptionId }, include: { users: { select: { updated_at: true } } },
  });
  if (!target) {
    if (renewalInvoiceId) throw new Error('Renewal subscription mapping missing');
    return;
  }
  if (target.status === 'CANCELLED' || target.status === 'SUSPENDED') return;
  // The delivery may be older than a cancellation, a renewal or an auto-renew edit.
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (sub.status === 'canceled') return;
  if (renewalInvoiceId && refundLifecycleEnabled()) {
    await recordRecurringInvoice(renewalInvoiceId, sub, target.user_id);
    return;
  }
  const period = periodOf(sub);
  await db.$transaction(async tx => {
    const owner = await lockPurchaser(tx, target.user_id);
    await tx.$queryRaw`SELECT id FROM subscriptions WHERE user_id = ${target.user_id} FOR UPDATE`;
    const latest = await tx.subscriptions.findFirst({
      where: { user_id: target.user_id }, orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    });
    if (latest?.id !== target.id || latest.status === 'CANCELLED' || latest.status === 'SUSPENDED') return;
    if (latest.updated_at.getTime() !== target.updated_at.getTime() || owner.updated_at.getTime() !== target.users.updated_at.getTime()) {
      throw new Error('Subscription changed during sync');
    }
    if (period && latest.current_period_end && period.end < latest.current_period_end) return;
    const grantManaged = refundLifecycleEnabled() && await tx.payment_benefit_grants.findFirst({
      where: { subscription_id: target.id }, select: { id: true },
    });
    const now = new Date();
    if (!grantManaged && period) {
      await tx.subscriptions.update({ where: { id: target.id }, data: {
        current_period_end: period.end, ...(period.start && { current_period_start: period.start }), updated_at: now,
      } });
    }
    if (renewalInvoiceId && (!period || period.end <= now)) return;
    await tx.users.update({ where: { id: target.user_id }, data: {
      ...(renewalInvoiceId ? { membership_tier: 'PREMIUM' } : { auto_renew: !sub.cancel_at_period_end }), updated_at: now,
    } });
  });
}
