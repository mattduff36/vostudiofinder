import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { publishedStudio } from '@/lib/studios/public-candidates';

export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview' || process.env.NEXT_PUBLIC_REVIEW_BUILD !== '1') {
    return new NextResponse(null, { status: 404 });
  }
  const query = request.nextUrl.searchParams.get('q')?.trim();
  if (!query || query.length < 3 || query.length > 120) return NextResponse.json([]);
  const cities = await db.studio_profiles.groupBy({
    by: ['city'],
    where: { ...publishedStudio, city: { startsWith: query, mode: 'insensitive' } },
    orderBy: { city: 'asc' }, take: 5,
  });
  return NextResponse.json(cities.map(({city}) => ({
    id: 'city-' + city, text: city, type: 'location', metadata: {},
  })), { headers: { 'Cache-Control': 'private, no-store' } });
}
