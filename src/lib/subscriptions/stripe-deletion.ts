import { db } from '@/lib/db';
import { performDowngrade } from './downgrade';

/** A deleted old Stripe subscription cannot revoke a newer paid entitlement. */
export async function endStripeSubscription(stripeSubscriptionId: string, deletedPeriodEnd?: Date): Promise<void> {
  const subscription = await db.subscriptions.findUnique({
    where: { stripe_subscription_id: stripeSubscriptionId },
    select: { user_id: true, current_period_end: true, status: true, cancelled_at: true },
  });
  if (!subscription) return;
  // A retry may follow both a successful cancellation write and a failed
  // downgrade. Recheck the entitlement without moving the original end date.
  if (subscription.status !== 'CANCELLED') {
    // A later one-time renewal can reuse a previously cancelled local row.
    if (subscription.cancelled_at) return;
    if (deletedPeriodEnd && subscription.current_period_end && subscription.current_period_end > deletedPeriodEnd) return;
    const now = new Date();
    const endedAt = subscription.current_period_end && subscription.current_period_end < now ? subscription.current_period_end : now;
    const changed = await db.subscriptions.updateMany({
      where: { stripe_subscription_id: stripeSubscriptionId, user_id: subscription.user_id,
        cancelled_at: null, status: subscription.status, current_period_end: subscription.current_period_end },
      data: { status: 'CANCELLED', cancelled_at: now, current_period_end: endedAt, updated_at: now },
    });
    if (!changed.count) throw new Error('Subscription changed during cancellation');
  }
  const result = await performDowngrade(subscription.user_id);
  if (result.error) throw new Error(result.error);
}
