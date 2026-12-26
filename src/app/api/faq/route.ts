import { db } from '@/lib/db';

export async function GET() {
  try {
    const faqs = await db.faq.findMany({
      select: { id: true, question: true, answer: true, sort_order: true },
      orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
    });
    return Response.json({ faqs });
  } catch {
    return Response.json({ error: 'FAQs unavailable' }, { status: 503 });
  }
}
