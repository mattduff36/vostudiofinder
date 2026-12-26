import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db } from '@/lib/db';
import { UserStatus, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { listPage } from '@/lib/admin/list-page';

/**
 * GET /api/admin/reservations
 * List pending/expired user reservations, one filtered page at a time.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    // Check admin authorization
    if (!session?.user || session.user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const parsed = z.object({
      status: z.enum(['PENDING', 'EXPIRED']).optional(),
      search: z.string().trim().max(250).default(''),
      page: z.coerce.number().int().positive().default(1),
    }).safeParse(Object.fromEntries(searchParams));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid reservation filters' }, { status: 400 });
    const { status, search } = parsed.data;
    const where: Prisma.usersWhereInput = {
      status: status ?? { in: [UserStatus.PENDING, UserStatus.EXPIRED] },
      ...(search ? { OR: [{ email: { contains: search, mode: 'insensitive' } }, { username: { contains: search, mode: 'insensitive' } }] } : {}),
    };

    const { range, pagination } = listPage(parsed.data.page, await db.users.count({ where }));
    const users = await db.users.findMany({
      ...range,
      where,
      select: {
        id: true,
        email: true,
        username: true,
        display_name: true,
        status: true,
        reservation_expires_at: true,
        payment_attempted_at: true,
        payment_retry_count: true,
        created_at: true,
        _count: {
          select: {
            payments: true,
          },
        },
      },
      orderBy: [
        { reservation_expires_at: 'asc' }, // Expiring soon first
        { created_at: 'desc' },
        { id: 'asc' },
      ],
    });

    // Calculate stats
    const now = new Date();
    const twoDaysFromNow = new Date();
    twoDaysFromNow.setDate(twoDaysFromNow.getDate() + 2);

    const stats = {
      pending: await db.users.count({
        where: { status: UserStatus.PENDING },
      }),
      expiringSoon: await db.users.count({
        where: {
          status: UserStatus.PENDING,
          reservation_expires_at: {
            lte: twoDaysFromNow,
            gte: now,
          },
        },
      }),
      failedPayments: await db.users.count({
        where: {
          status: UserStatus.PENDING,
          payment_retry_count: {
            gte: 1,
          },
        },
      }),
      expired: await db.users.count({
        where: { status: UserStatus.EXPIRED },
      }),
    };

    return NextResponse.json({
      users,
      stats,
      pagination,
    });
  } catch (error) {
    console.error('Error fetching reservations:', error);
    return NextResponse.json(
      { error: 'Failed to fetch reservations' },
      { status: 500 }
    );
  }
}
