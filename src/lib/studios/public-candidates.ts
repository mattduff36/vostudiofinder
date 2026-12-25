import type { Prisma } from '@prisma/client';
import type { StudioSearchMapMarker, StudioSearchStudio } from '@/components/search/studios-page-types';
import { db } from '@/lib/db';
import { getTierLimits } from '@/lib/membership-tiers';
import { publicMapPoint } from '@/lib/studios/public-location';
import {
  applyPublicTierLimits, effectivePublicTier, publicMembershipSelect, publicOwner, resolvePublicTiers,
} from '@/lib/subscriptions/public-entitlements';

const BATCH_SIZE = 250;
export const publishedStudio = {
  studio_studio_types: { some: {} },
  status: 'ACTIVE',
  is_profile_visible: true,
  admin_review: false,
  users: { status: 'ACTIVE', deletion_status: 'ACTIVE', deletion_requested_at: null, deletion_scheduled_for: null },
} satisfies Prisma.studio_profilesWhereInput;

const visibleStudio = {
  ...publishedStudio,
  latitude: { not: null },
  longitude: { not: null },
} satisfies Prisma.studio_profilesWhereInput;

const images = {
  orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  select: { image_url: true, alt_text: true },
} satisfies Prisma.studio_imagesFindManyArgs;

interface PublicMarker extends StudioSearchMapMarker {
  latitude: number;
  longitude: number;
  users: { username: string; avatar_url: string | null };
}

export interface PublicCandidate {
  marker: PublicMarker;
  hasCity: boolean;
  ownerId: string;
  tier: ReturnType<typeof effectivePublicTier>;
  createdAt?: Date;
  distance?: number;
  rating?: number;
}

/** Retain only public pin data and ranking keys, not full cards or entitlement records. */
export async function loadPublicCandidates(
  filters: Prisma.studio_profilesWhereInput[],
  requestedTypes: string[],
  includeCreatedAt: boolean,
) {
  const candidates: PublicCandidate[] = [];
  const now = new Date();
  let after: string | undefined;
  for (;;) {
    const batch = await db.studio_profiles.findMany({
      where: {
        ...visibleStudio,
        // The unfiltered map also includes pins without a public city label.
        ...(filters.length ? { AND: filters, city: { not: '' } } : {}),
        ...(after !== undefined ? { id: { gt: after } } : {}),
      },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
      select: {
        id: true, name: true, city: true, latitude: true, longitude: true,
        show_exact_location: true, is_verified: true, created_at: includeCreatedAt,
        users: { select: { ...publicMembershipSelect, username: true, avatar_url: true } },
        studio_studio_types: { orderBy: { id: 'asc' }, select: { studio_type: true } },
        studio_images: { ...images, take: 1 },
      },
    });
    const tiers = await resolvePublicTiers(batch.map(row => row.users), now);
    for (const row of batch) {
      const tier = tiers.get(row.users.id) ?? effectivePublicTier(row.users, now);
      const studio = applyPublicTierLimits(row, tier);
      const types = studio.studio_studio_types;
      if (!types.length || (requestedTypes.length && !types.some(t => requestedTypes.includes(t.studio_type)))) continue;
      const { latitude, longitude } = publicMapPoint(studio);
      if (latitude === null || longitude === null) continue;
      candidates.push({
        hasCity: Boolean(studio.city),
        ownerId: studio.users.id,
        tier,
        ...(includeCreatedAt ? { createdAt: studio.created_at } : {}),
        marker: {
          id: studio.id,
          name: studio.name,
          latitude,
          longitude,
          show_exact_location: studio.show_exact_location === true,
          is_verified: studio.is_verified,
          studio_studio_types: types,
          users: { username: studio.users.username, avatar_url: studio.users.avatar_url },
          studio_images: studio.studio_images,
        },
      });
    }
    if (batch.length < BATCH_SIZE) break;
    // Advance by the raw batch even when no studio survived the public filters.
    after = batch[batch.length - 1]!.id;
  }
  return candidates;
}

export async function loadPublicRatings(candidates: PublicCandidate[]) {
  for (let start = 0; start < candidates.length; start += BATCH_SIZE) {
    const batch = candidates.slice(start, start + BATCH_SIZE);
    const ratings = await db.reviews.groupBy({
      by: ['studio_id'],
      where: { status: 'APPROVED', studio_id: { in: batch.map(c => c.marker.id) } },
      _avg: { rating: true },
    });
    const averages = new Map(ratings.map(row => [row.studio_id, row._avg.rating]));
    for (const candidate of batch) {
      const average = averages.get(candidate.marker.id);
      if (average != null) candidate.rating = average;
    }
  }
}

export async function loadPublicCards(page: PublicCandidate[]): Promise<StudioSearchStudio[]> {
  const cards: StudioSearchStudio[] = [];
  for (let start = 0; start < page.length; start += BATCH_SIZE) {
    const batch = page.slice(start, start + BATCH_SIZE);
    const rows = await db.studio_profiles.findMany({
      where: { ...visibleStudio, city: { not: '' }, id: { in: batch.map(c => c.marker.id) } },
      take: batch.length,
      select: {
        id: true, city: true, short_about: true, phone: true, show_phone: true, website_url: true,
        is_premium: true, is_featured: true, created_at: true, updated_at: true,
        users: { select: { id: true, username: true, display_name: true, avatar_url: true } },
        studio_services: { select: { service: true } },
        studio_images: { ...images, take: getTierLimits('PREMIUM').imagesMax },
        _count: { select: { reviews: { where: { status: 'APPROVED' } } } },
      },
    });
    const byId = new Map(rows.map(row => [row.id, row]));
    for (const { marker, ownerId, tier, distance } of batch) {
      const row = byId.get(marker.id);
      if (!row || row.users.id !== ownerId) continue;
      const studio = applyPublicTierLimits(row, tier);
      const owner = publicOwner(studio.users);
      const card = {
        ...marker,
        city: studio.city,
        address: studio.city,
        location: studio.city,
        description: studio.short_about || '',
        short_about: studio.short_about,
        phone: studio.show_phone ? studio.phone : null,
        website_url: studio.website_url,
        is_premium: studio.is_premium,
        is_featured: studio.is_featured,
        created_at: studio.created_at,
        updated_at: studio.updated_at,
        owner: { ...owner, id: studio.users.id },
        users: owner,
        studio_services: studio.studio_services,
        studio_images: studio.studio_images,
        _count: studio._count,
        ...(distance !== undefined ? { distance } : {}),
      };
      cards.push(card);
    }
  }
  return cards;
}
