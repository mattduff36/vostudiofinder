import { MetadataRoute } from 'next';
import { db } from '@/lib/db';
import { getBaseUrl } from '@/lib/seo/site';

import { publishedStudio } from '@/lib/studios/public-candidates';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getBaseUrl();

  // Static routes
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/studios`,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/help`,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/terms`,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/privacy`,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
  ];

  // Propagate database errors so crawlers never cache a partial list as a successful sitemap.
  const studios = await db.studio_profiles.findMany({
    where: publishedStudio,
    select: { updated_at: true, users: { select: { username: true } } },
  });
  const studioRoutes: MetadataRoute.Sitemap = studios.map(studio => ({
    url: `${baseUrl}/${encodeURIComponent(studio.users.username)}`,
    lastModified: studio.updated_at,
    changeFrequency: 'weekly',
    priority: 0.8,
  }));
  return [...staticRoutes, ...studioRoutes];
}
