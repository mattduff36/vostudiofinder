import type { StudioSearchResponse } from '@/components/search/studios-page-types';
import type { StudioSearchInput } from '@/lib/validations/studio';
import {
  loadPublicCandidates, loadPublicCards, loadPublicRatings, type PublicCandidate,
} from '@/lib/studios/public-candidates';

export const DEFAULT_STUDIOS_PAGE_SIZE = 30;

interface BrowseStudiosPageOptions {
  page: number;
  limit?: number;
}

interface PublicPageOptions extends BrowseStudiosPageOptions {
  offset?: number;
  seed?: number;
  sortBy?: StudioSearchInput['sortBy'];
  sortOrder?: StudioSearchInput['sort_order'];
}

function mulberry32(seed: number): () => number {
  return function random() {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleArray<T>(array: T[], seed: number): T[] {
  const random = mulberry32(seed);
  for (let index = array.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    const currentItem = array[index];
    array[index] = array[swapIndex]!;
    array[swapIndex] = currentItem!;
  }
  return array;
}

function prioritizeStudios(studios: PublicCandidate[], seed: number) {
  const pinned: PublicCandidate[] = [];
  const verified: PublicCandidate[] = [];
  const withImages: PublicCandidate[] = [];
  const withoutImages: PublicCandidate[] = [];
  for (const studio of studios) {
    const { marker } = studio;
    if (marker.users.username === 'VoiceoverGuy') pinned.push(studio);
    else if (!marker.studio_images?.length) withoutImages.push(studio);
    else if (marker.is_verified) verified.push(studio);
    else withImages.push(studio);
  }
  return [
    ...pinned,
    ...shuffleArray(verified, seed),
    ...shuffleArray(withImages, seed + 1),
    ...shuffleArray(withoutImages, seed + 2),
  ];
}

async function rankStudios(studios: PublicCandidate[], seed: number, { sortBy, sortOrder }: PublicPageOptions) {
  if (!sortBy || (sortBy === 'distance' && studios[0]?.distance === undefined)) {
    return prioritizeStudios(studios, seed);
  }
  if (sortBy === 'rating') await loadPublicRatings(studios);
  const direction = sortOrder === 'desc' ? -1 : 1;
  const names = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  // Stable sort retains the scan's ascending id order for ties in either direction.
  return studios.sort((a, b) => {
    switch (sortBy) {
      case 'name': return direction * names.compare(a.marker.name, b.marker.name);
      case 'created_at': return direction * (a.createdAt!.getTime() - b.createdAt!.getTime());
      case 'distance': return direction * (a.distance! - b.distance!);
      case 'rating':
        if (a.rating === undefined) return b.rating === undefined ? 0 : 1;
        if (b.rating === undefined) return -1;
        return direction * (a.rating - b.rating);
    }
  });
}

export function getDailyStudioShuffleSeed(date = new Date()): number {
  return Math.floor(date.getTime() / (1000 * 60 * 60 * 24));
}

export async function buildPublicStudiosPage(
  candidates: PublicCandidate[],
  options: PublicPageOptions,
): Promise<{ response: StudioSearchResponse; seed: number }> {
  const page = Math.max(1, options.page);
  const limit = options.limit ?? DEFAULT_STUDIOS_PAGE_SIZE;
  const offset = options.offset ?? (page - 1) * limit;
  const seed = options.seed ?? getDailyStudioShuffleSeed();
  const ranked = await rankStudios(candidates.filter(c => c.hasCity), seed, options);
  const totalCount = ranked.length;
  const hasMore = totalCount > offset + limit;
  const studios = await loadPublicCards(ranked.slice(offset, offset + limit));
  return {
    seed,
    response: {
      studios,
      mapMarkers: candidates.map(candidate => candidate.marker),
      pagination: {
        page, limit, offset, totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit)),
        hasNextPage: hasMore,
        hasPrevPage: offset > 0,
        hasMore,
      },
      filters: {},
      searchCoordinates: null,
      searchRadius: null,
    },
  };
}

export async function getPublicStudiosBrowsePage(options: BrowseStudiosPageOptions) {
  return buildPublicStudiosPage(await loadPublicCandidates([], [], false), options);
}
