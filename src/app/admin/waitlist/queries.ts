'use server';

import { Role, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireRole } from '@/lib/auth-guards';
import { db } from '@/lib/db';
import { encodeCsv } from '@/lib/csv';
import { listPage } from '@/lib/admin/list-page';

const filters = z.object({
  page: z.number().int().positive(),
  search: z.string().max(250),
  type: z.enum(['ALL', 'GENERAL', 'FEATURED']),
});
const orderBy = [{ created_at: 'desc' }, { id: 'asc' }] satisfies Prisma.waitlistOrderByWithRelationInput[];

export async function readWaitlist(input: z.infer<typeof filters>) {
  await requireRole(Role.ADMIN);
  const { page, search, type } = filters.parse(input);
  // Preserve literal substring matching for SQL wildcard characters.
  const contains = search.replace(/[\\%_]/g, '\\$&');
  const where: Prisma.waitlistWhereInput = {
    ...(type !== 'ALL' ? { type } : {}),
    ...(search ? { OR: [{ name: { contains, mode: 'insensitive' } }, { email: { contains, mode: 'insensitive' } }] } : {}),
  };
  const { pagination, range } = listPage(page, await db.waitlist.count({ where }));
  const entries = await db.waitlist.findMany({ where, orderBy, ...range });
  return { entries, pagination };
}

export async function exportWaitlistCsv() {
  await requireRole(Role.ADMIN);
  const entries = await db.waitlist.findMany({ orderBy, select: { name: true, email: true, created_at: true } });
  return encodeCsv([
    ['Name', 'Email', 'Joined Date'],
    ...entries.map(entry => [entry.name, entry.email, entry.created_at.toISOString()]),
  ]);
}
