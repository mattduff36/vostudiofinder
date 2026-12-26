import { randomUUID } from 'node:crypto';
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { checkSandbox, sandbox } from '@/lib/dev3';
import { db } from '@/lib/db';
import { stripe } from '@/lib/stripe';
import { processCampaignQueue } from '@/lib/email/campaign-worker';

async function reviewer() {
  if (!sandbox()) return null;
  checkSandbox();
  const session = await getServerSession(authOptions);
  return session?.user?.role === 'ADMIN' ? session.user.id : null;
}

export async function GET(request: Request) {
  if (!(await reviewer())) return new NextResponse(null, {status:403});
  const params = new URL(request.url).searchParams;
  const id = params.get('id');
  if (id) {
    const [item] = await db.$queryRaw<{body:string}[]>`SELECT body FROM dev3_inbox WHERE id = ${id}`;
    return NextResponse.json({body: item?.body ?? ''});
  }
  const offset = Math.max(0, Number.parseInt(params.get('offset') || '0',10) || 0);
  return NextResponse.json(await db.$queryRaw`SELECT id, recipient, subject, created FROM dev3_inbox
    ORDER BY created DESC, id LIMIT 26 OFFSET ${offset}`);
}

export async function POST(request: Request) {
  const uid = await reviewer();
  if (!uid) return new NextResponse(null, {status:403});
  const input = await request.json();
  if (input.action === 'queue') return NextResponse.json(await processCampaignQueue());
  if (input.action !== 'payment' || !/^[a-f0-9-]{36}$/.test(input.key)) return new NextResponse(null,{status:400});
  // No customer identity, email address, saved card or production payment is sent to Stripe.
  const intent = await stripe.paymentIntents.create({
    amount:3000, currency:'gbp', payment_method_types:['card'], payment_method:'pm_card_visa',
    confirm:true, description:'Dev 3 admin refund exercise', metadata:{ environment:'vsf-dev3' },
  }, {idempotencyKey:'vsf-dev3-'+uid+'-'+input.key});
  if (intent.livemode || intent.status !== 'succeeded') throw new Error('Expected a successful sandbox payment');
  const item = await db.payments.upsert({
    where:{stripe_payment_intent_id:intent.id}, update:{},
    create:{id:'dev3-'+randomUUID(), user_id:uid, amount:intent.amount_received, currency:intent.currency,
      status:'SUCCEEDED', stripe_payment_intent_id:intent.id, updated_at:new Date(),
      metadata:{dev3:true, purpose:'Dev 3 refund exercise'}},
  });
  return NextResponse.json({id:item.id});
}
