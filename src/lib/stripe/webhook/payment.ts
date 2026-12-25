import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import type Stripe from 'stripe';
import { db } from '@/lib/db';
import { stripe } from '@/lib/stripe';
import { sendTemplatedEmail } from '@/lib/email/send-templated';
import { refundLifecycleEnabled } from '@/lib/payments/refunds/contracts';
import { metadataRecord, providerId } from '@/lib/payments/refunds/identity';
import {
  grantPurchasedFeatured, grantPurchasedMembership, lockPurchaser, renewPurchasedMembership,
} from '@/lib/payments/purchased-benefits';
import { parseCouponMembershipMonths, validateMembershipMetadata } from './metadata';
import { sendMembershipConfirmationEmail } from './email';

/** Same permanent unlock as setLegacyVoiceoverUnlocked, within the purchase transaction. */
export async function unlockVoiceover(tx: Prisma.TransactionClient, userId: string, now: Date) {
  const key = 'legacy_voiceover_unlocked_at';
  await tx.user_metadata.upsert({
    where: { user_id_key: { user_id: userId, key } }, update: {},
    create: { id: randomUUID(), user_id: userId, key, value: now.toISOString(), updated_at: now },
  });
}

// Retain the payment even if fulfillment fails (e.g. no remaining Featured slots).
// Only a server-written pending marker or an exact ledger purchase is resumable.
async function recordCheckout(session: Stripe.Checkout.Session, userId: string, intent: Stripe.PaymentIntent | null,
  currency: string, ledger: boolean) {
  const now = new Date();
  const data = {
    user_id: userId, stripe_checkout_session_id: session.id, stripe_payment_intent_id: intent?.id ?? null,
    stripe_charge_id: providerId(intent?.latest_charge), amount: intent?.amount ?? 0,
    currency: intent?.currency ?? currency, status: 'SUCCEEDED' as const, updated_at: now,
    metadata: {
      ...session.metadata, webhook_fulfillment: 'pending', grant_model: ledger ? 'payment_benefit_v1' : 'legacy',
    },
  };
  // A failed attempt can precede success on the same intent.
  if (intent) {
    await db.payments.updateMany({
      where: {
        stripe_payment_intent_id: intent.id, stripe_checkout_session_id: null, user_id: userId,
        status: 'FAILED', refunded_amount: 0, amount: intent.amount, currency: intent.currency,
      },
      data,
    });
  }
  return db.payments.upsert({
    where: { stripe_checkout_session_id: session.id }, update: {},
    create: { ...data, id: randomUUID(), created_at: intent ? now : new Date(session.created * 1000) },
    select: { id: true },
  });
}

export async function completePayment(session: Stripe.Checkout.Session) {
  const { purpose, studio_id: studioId } = session.metadata ?? {};
  const featured = purpose === 'featured_upgrade';
  if (!featured && purpose !== 'membership' && purpose !== 'membership_renewal' && purpose !== 'membership_upgrade') return;
  const validated = validateMembershipMetadata(session.metadata, purpose);
  if (!validated.valid || (featured && !studioId)) throw new Error('Invalid checkout metadata');
  const { user_id: userId, user_email: email, user_name: name, renewal_type: renewal, current_expiry } = validated.data;
  const expanded = await stripe.checkout.sessions.retrieve(session.id, {
    expand: featured ? ['payment_intent'] : ['payment_intent', 'total_details.breakdown'],
  });
  const intent = expanded.payment_intent;
  if (typeof intent === 'string' || (intent ? intent.status !== 'succeeded' : expanded.amount_total !== 0)) {
    throw new Error('Checkout settlement not confirmed');
  }
  const ledger = refundLifecycleEnabled();
  const recorded = await recordCheckout(session, userId, intent, expanded.currency || 'gbp', ledger);
  const { membershipMonths } = featured ? { membershipMonths: 0 } : await parseCouponMembershipMonths(expanded);

  // Distinct Stripe event IDs and expired attempts can refer to the same purchase.
  // Serialize by owner then payment; commit marker, benefit and unlock together.
  const result = await db.$transaction(async tx => {
    const user = await lockPurchaser(tx, userId);
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${recorded.id} FOR UPDATE`;
    const payment = await tx.payments.findUniqueOrThrow({ where: { id: recorded.id } });
    const metadata = metadataRecord(payment.metadata);
    if (payment.user_id !== userId || payment.stripe_checkout_session_id !== session.id ||
        payment.stripe_payment_intent_id !== (intent?.id ?? null) || metadata.purpose !== purpose ||
        (featured && metadata.studio_id !== studioId) || metadata.renewal_type !== renewal) {
      throw new Error('Checkout payment identity changed');
    }
    if (metadata.webhook_fulfillment === 'applied' || metadata.verification_bypass_detected) return null;
    if (ledger && metadata.grant_model === 'payment_benefit_v1') {
      const known = await tx.payment_benefit_grants.findUnique({ where: { source_key: `payment/${payment.id}` } });
      if (known) return null;
    } else if (ledger || metadata.grant_model !== 'legacy' || metadata.webhook_fulfillment !== 'pending') {
      throw new Error('Historical checkout requires reviewed attribution');
    }
    if (payment.status !== 'SUCCEEDED' || payment.refunded_amount !== 0) throw new Error('Payment requires review');
    const now = new Date();
    if (!featured && intent && !user.email_verified) {
      await tx.payments.update({ where: { id: payment.id }, data: {
        metadata: { ...metadata, verification_bypass_detected: true, warning: 'Payment succeeded for unverified email' },
        updated_at: now,
      } });
      console.warn('[Stripe] Unverified payment recorded without membership');
      return null;
    }
    const context = { tx, ledger, zeroAmount: !intent, createdAt: new Date(session.created * 1000) };
    let featuredUntil: Date | undefined;
    if (featured && studioId) {
      featuredUntil = new Date(now);
      featuredUntil.setMonth(featuredUntil.getMonth() + 6);
      await grantPurchasedFeatured(userId, studioId, payment.id, now, featuredUntil, context);
    } else {
      if (purpose === 'membership_renewal' && (intent || ledger)) {
        if (renewal !== 'early' && renewal !== 'standard' && renewal !== '5year') throw new Error('Invalid renewal type');
        await renewPurchasedMembership(userId, payment.id, renewal, context);
      } else {
        const tracking = intent ? { payment_attempted_at: user.payment_attempted_at ?? now, payment_retry_count: 0 } : undefined;
        await grantPurchasedMembership(userId, payment.id, membershipMonths, providerId(session.customer), tracking, context);
      }
      if (membershipMonths >= 12 || (intent && purpose === 'membership_renewal')) await unlockVoiceover(tx, userId, now);
    }
    await tx.payments.update({ where: { id: payment.id }, data: {
      metadata: { ...metadata, webhook_fulfillment: 'applied' }, updated_at: now,
    } });
    return { payment, displayName: user.display_name, featuredUntil };
  });

  // Only the committing transaction attempts a best-effort confirmation.
  if (!result) return;
  try {
    if (result.featuredUntil) {
      await sendTemplatedEmail({
        to: email, templateKey: 'featured-upgrade',
        variables: { featuredUntil: result.featuredUntil.toLocaleDateString('en-GB', { dateStyle: 'long' }) },
      });
    } else if (intent) {
      const customerId = providerId(session.customer);
      const customer = customerId ? await stripe.customers.retrieve(customerId) : null;
      const contact = customer && !customer.deleted ? customer : null;
      await sendMembershipConfirmationEmail({
        userId, recipientEmail: contact?.email || email, customerName: name || contact?.name || result.displayName || 'Valued Member',
        paymentAmount: result.payment.amount, paymentCurrency: result.payment.currency, paymentId: result.payment.id,
        isRenewal: purpose === 'membership_renewal', membershipMonths,
        ...(renewal && { renewalType: renewal }), ...(current_expiry && { currentExpiry: current_expiry }),
      });
    }
  } catch {
    console.warn('[Stripe] Checkout confirmation failed');
  }
}

export async function recordPaymentFailure(intent: Stripe.PaymentIntent) {
  const userId = intent.metadata?.user_id;
  if (!userId || intent.status === 'succeeded') return;
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const user = await tx.users.findUnique({ where: { id: userId }, select: { payment_attempted_at: true } });
    if (!user) return;
    const now = new Date();
    const inserted = await tx.payments.createMany({
      data: [{
        id: randomUUID(), user_id: userId, stripe_payment_intent_id: intent.id,
        stripe_charge_id: providerId(intent.latest_charge), amount: intent.amount, currency: intent.currency,
        status: 'FAILED', updated_at: now, metadata: {
          ...intent.metadata, error: intent.last_payment_error?.message || 'Payment failed',
          error_code: intent.last_payment_error?.code, error_type: intent.last_payment_error?.type,
        },
      }],
      skipDuplicates: true,
    });
    if (!inserted.count) {
      await tx.payments.updateMany({
        where: { stripe_payment_intent_id: intent.id, user_id: userId, status: 'PENDING', refunded_amount: 0 },
        data: { status: 'FAILED', updated_at: now },
      });
      return;
    }
    await tx.users.update({ where: { id: userId }, data: {
      payment_attempted_at: user.payment_attempted_at ?? now, payment_retry_count: { increment: 1 }, updated_at: now,
    } });
  });
}
