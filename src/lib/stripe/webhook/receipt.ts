import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import type Stripe from 'stripe';
import { db } from '@/lib/db';

const LEASE_MS = 5 * 60_000;

/** The attempt number fences late completions, even for retries in the same millisecond. */
export async function claimEvent(event: Stripe.Event) {
  const now = new Date();
  const stale = new Date(now.getTime() - LEASE_MS);
  const key = { stripe_event_id: event.id, type: event.type };
  const inserted = await db.stripe_webhook_events.createMany({
    data: [{
      ...key, id: randomUUID(), payload: event.data.object as unknown as Prisma.InputJsonValue,
      created_at: now, last_attempt_at: now, attempt_count: 1, processed: false,
    }],
    skipDuplicates: true,
  });
  if (inserted.count === 1) return 1;

  // A failed attempt releases immediately. Pre-lease receipts have only created_at.
  const [claimed] = await db.stripe_webhook_events.updateManyAndReturn({
    where: {
      ...key, processed: false,
      OR: [
        { error: { not: null } },
        { last_attempt_at: { lte: stale } },
        { last_attempt_at: null, created_at: { lte: stale } },
      ],
    },
    data: { last_attempt_at: now, attempt_count: { increment: 1 }, processed_at: null, error: null },
    select: { attempt_count: true },
  });
  if (claimed) return claimed.attempt_count;

  const receipt = await db.stripe_webhook_events.findUniqueOrThrow({
    where: { stripe_event_id: event.id }, select: { processed: true, type: true },
  });
  if (receipt.type !== event.type) throw new Error('Stripe event identity changed');
  return receipt.processed ? 'processed' : 'busy';
}

export async function finishEvent(eventId: string, attempt: number, success: boolean) {
  const result = await db.stripe_webhook_events.updateMany({
    where: { stripe_event_id: eventId, attempt_count: attempt, processed: false, error: null },
    data: {
      processed: success, processed_at: success ? new Date() : null,
      error: success ? null : 'WEBHOOK_PROCESSING_FAILED',
    },
  });
  if (result.count !== 1) throw new Error('Stripe event claim lost');
}
