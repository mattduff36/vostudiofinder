import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { publicMapPoint } from '@/lib/studios/public-location';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get('q');

    if (!query || query.length < 2) {
      return NextResponse.json({ users: [] });
    }

    // Search for users by username or display name
    const users = await db.users.findMany({
      where: {
        OR: [
          {
            username: {
              contains: query,
              mode: 'insensitive'
            }
          },
          {
            display_name: {
              contains: query,
              mode: 'insensitive'
            }
          }
        ]
      },
      select: {
        id: true,
        username: true,
        display_name: true,
        studio_profiles: {
          select: {
            city: true,
            latitude: true,
            longitude: true,
            show_exact_location: true,
          }
        }
      },
      take: 10
    });

    // Format users for suggestions
    const formattedUsers = users.map(user => {
      const { latitude, longitude } = publicMapPoint(user.studio_profiles ?? {});

      return {
        id: user.id,
        username: user.username,
        display_name: user.display_name,
        location: user.studio_profiles?.city || null,
        coordinates: latitude !== null && longitude !== null ? { lat: latitude, lng: longitude } : null,
      };
    });

    return NextResponse.json({ users: formattedUsers }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Error searching users:', error);
    return NextResponse.json(
      { error: 'Failed to search users' },
      { status: 500 }
    );
  }
}

