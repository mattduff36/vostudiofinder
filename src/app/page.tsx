import { publishedStudio } from '@/lib/studios/public-candidates';
import { unstable_cache } from 'next/cache';
import { Metadata } from 'next';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db } from '@/lib/db';
import { HomePage } from '@/components/home/HomePage';
import {
  getBaseUrl,
  SITE_NAME,
  SITE_NAME_ALT,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  TWITTER_HANDLE,
} from '@/lib/seo/site';

const HOME_TITLE = 'Voiceover Studio Finder | Voiceover & Podcast Recording Studios';
const HOME_DESCRIPTION = 'Discover professional voiceover and podcast studios near you. Find Audio Producers and Pro Voiceover Coaches with Recording Studios Worldwide.';

export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    type: 'website',
    locale: 'en_US',
    siteName: SITE_NAME,
    url: getBaseUrl(),
    images: [
      {
        url: `${getBaseUrl()}/images/homepage.jpg`,
        width: 1200,
        height: 630,
        alt: HOME_TITLE,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    site: TWITTER_HANDLE,
    images: [`${getBaseUrl()}/images/homepage.jpg`],
  },
};

// Cache homepage for 10 minutes (600 seconds)
export const revalidate = 600;

const communityStats = unstable_cache(async () => {
  const [stats] = await db.$queryRaw<Array<{ studios: number; countries: number; users: number }>>`
    SELECT COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS studios,
      COUNT(DISTINCT NULLIF(TRIM(location), ''))::int AS countries,
      (SELECT COUNT(*)::int FROM users) AS users
    FROM studio_profiles`;
  if (!stats) throw new Error('No statistics returned');
  return stats;
}, ['community-v1'], { revalidate: 600 });

export default async function Home() {
  const session = await getServerSession(authOptions);

  let featuredStudiosRaw: any[] = [];

  try {
    const now = new Date();
    featuredStudiosRaw = await db.studio_profiles.findMany({
      where: {
        ...publishedStudio,
        is_featured: true,
        OR: [
          { featured_until: null },
          { featured_until: { gte: now } }
        ]
      },
      include: {
        users: {
          select: {
            display_name: true,
            username: true,
            avatar_url: true,
          },
        },
        studio_services: true,
        studio_studio_types: {
          select: {
            studio_type: true,
          },
        },
        studio_images: {
          take: 1,
          orderBy: { sort_order: 'asc' },
        },
        _count: {
          select: { reviews: true },
        },
      },
      orderBy: { id: 'asc' },
    });
  } catch (error) {
    console.error('Error fetching featured studios:', error);
  }

  const voiceoverGuy = featuredStudiosRaw.find((studio) => studio.users?.username === 'VoiceoverGuy');
  const otherStudios = featuredStudiosRaw.filter((studio) => studio.users?.username !== 'VoiceoverGuy');

  // Preserve the client's pinned first listing and rotate the other eligible cards.
  const start = Math.floor(Date.now() / 86400000) % Math.max(1, otherStudios.length);
  const rotated = [...otherStudios.slice(start), ...otherStudios.slice(0, start)];
  const featuredStudios = voiceoverGuy ? [voiceoverGuy, ...rotated.slice(0, 5)] : rotated.slice(0, 6);
  const stats = await communityStats().catch(() => {
    console.warn('Community totals temporarily unavailable');
    return null;
  });

  const serializedStudios = featuredStudios.map((studio) => ({
    id: studio.id,
    name: studio.name,
    is_premium: studio.is_premium,
    is_verified: studio.is_verified,
    is_featured: studio.is_featured,
    studio_services: studio.studio_services.map(({ service }: { service: string }) => ({ service })),
    studio_studio_types: studio.studio_studio_types,
    _count: studio._count,
    description: studio.short_about || '',
    owner: studio.users
      ? {
          username: studio.users.username,
          display_name: studio.users.display_name,
          avatar_url: studio.users.avatar_url,
        }
      : undefined,
    location: studio.city || '',
    city: studio.city || '',
    address: studio.city || '',
    studio_images:
      studio.studio_images?.map((img: any) => ({
        image_url: img.image_url,
        alt_text: img.alt_text,
      })) || [],
  }));

  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    alternateName: SITE_NAME_ALT,
    url: getBaseUrl(),
    description: SITE_DESCRIPTION,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${getBaseUrl()}/studios?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }} />
      <HomePage
        session={session}
        featuredStudios={serializedStudios}
        stats={{
          totalStudios: stats?.studios ?? 0,
          totalUsers: stats?.users ?? 0,
          totalCountries: stats?.countries ?? 0,
        }}
      />
    </>
  );
}

