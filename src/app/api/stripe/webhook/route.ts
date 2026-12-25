import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { stripe } from '@/lib/stripe';
import { ingestRefundEvent, isRefundEvent } from '@/lib/payments/refunds/service';
import { providerId } from '@/lib/payments/refunds/identity';
import { claimEvent, finishEvent } from '@/lib/stripe/webhook/receipt';
import { completePayment, recordPaymentFailure } from '@/lib/stripe/webhook/payment';
import { completeSubscription, periodOf, syncSubscription } from '@/lib/stripe/webhook/subscription';
import { endStripeSubscription } from '@/lib/subscriptions/stripe-deletion';

async function dispatch(event: Stripe.Event) {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      if (session.mode === 'payment') await completePayment(session);
      if (session.mode === 'subscription') await completeSubscription(session);
      break;
    }
    case 'payment_intent.payment_failed':
      await recordPaymentFailure(event.data.object);
      break;
    case 'charge.failed': {
      const intentId = providerId(event.data.object.payment_intent);
      if (intentId) await recordPaymentFailure(await stripe.paymentIntents.retrieve(intentId));
      break;
    }
    case 'customer.subscription.updated':
      await syncSubscription(event.data.object.id);
      break;
    case 'customer.subscription.deleted': {
      const sub = event.data.object;
      await endStripeSubscription(sub.id, periodOf(sub)?.end);
      break;
    }
    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice & { subscription?: string | Stripe.Subscription };
      if (invoice.billing_reason !== 'subscription_cycle') break;
      const subscriptionId = providerId(invoice.parent?.subscription_details?.subscription) ?? providerId(invoice.subscription);
      if (!subscriptionId) throw new Error('Renewal invoice subscription missing');
      await syncSubscription(subscriptionId, invoice.id);
      break;
    }
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'Stripe webhook not configured' }, { status: 500 });
  const signature = request.headers.get('stripe-signature');
  if (!signature) return NextResponse.json({ error: 'Missing Stripe signature' }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 400 });
  }

  try {
    // Refund reconciliation owns its separate receipts, including when paused.
    if (isRefundEvent(event.type)) {
      const result = await ingestRefundEvent(event);
      return NextResponse.json({ received: true, reconciliation_pending: result.pending }, { status: result.pending ? 202 : 200 });
    }
    const attempt = await claimEvent(event);
    if (attempt === 'processed') return NextResponse.json({ received: true, skipped: true });
    // A concurrent request might still fail. Do not acknowledge unsettled work.
    if (attempt === 'busy') return NextResponse.json({ error: 'Webhook processing in progress' }, { status: 503 });
    try {
      await dispatch(event);
      await finishEvent(event.id, attempt, true);
    } catch (error) {
      await finishEvent(event.id, attempt, false);
      throw error;
    }
    return NextResponse.json({ received: true });
  } catch {
    console.error('[Stripe] Webhook processing failed', { eventId: event.id, type: event.type });
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
