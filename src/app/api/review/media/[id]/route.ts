import { db } from '@/lib/db';
import { sandbox } from '@/lib/dev3';

export async function GET(_req: Request, {params}: {params: Promise<{id:string}>}) {
  if (!sandbox()) return new Response(null,{status:404});
  const { id } = await params;
  const [entry] = await db.$queryRaw<{data:Uint8Array}[]>`SELECT data FROM dev3_media WHERE id = ${id}`;
  if (!entry) return new Response(null,{status:404});
  return new Response(new Uint8Array(entry.data),{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
}
