import { publicProfileLocation } from '@/lib/studios/public-location';
import { applyPublicTierLimits, effectivePublicTier, publicMembershipSelect, resolvePublicTiers } from '@/lib/subscriptions/public-entitlements';
import { Metadata } from 'next';
import { profileUsername } from '@/lib/studios/profile-path';
import { notFound, redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db } from '@/lib/db';
import { ModernStudioProfileV3 } from '@/components/studio/profile/ModernStudioProfileV3';
import { EnhancedUserProfile } from '@/components/profile/EnhancedUserProfile';
import { getBaseUrl, SITE_NAME } from '@/lib/seo/site';
import { buildProfileMetaTitle } from '@/lib/seo/profile-title';

interface UsernamePageProps {
  params: Promise<{ username: string }>;
}

function getPrimaryRelationItem<T>(relation: T | T[] | null | undefined): T | null {
  if (Array.isArray(relation)) {
    return relation[0] ?? null;
  }

  return relation ?? null;
}

function buildRobotsMetadata(shouldIndex: boolean): Metadata['robots'] {
  return {
    index: shouldIndex,
    follow: shouldIndex,
    googleBot: {
      index: shouldIndex,
      follow: shouldIndex,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  };
}

function buildNonPublicProfileMetadata(title: string, description?: string): Metadata {
  return {
    title,
    ...(description ? { description } : {}),
    robots: buildRobotsMetadata(false),
  };
}

// Generate static params for all active studio profiles with visible profiles
// Falls back to on-demand rendering if database is unavailable during build
export async function generateStaticParams() {
  try {
    const users = await db.users.findMany({
      where: {
        studio_profiles: {
          status: 'ACTIVE',
          is_profile_visible: true,
        },
      },
      select: {
        username: true,
      },
    });

    return users.map((user) => ({
      username: user.username,
    }));
  } catch (error) {
    console.warn('Could not generate static params for user profiles, falling back to on-demand rendering:', error);
    // Return empty array - pages will be generated on-demand with ISR
    return [];
  }
}

// Evaluate privacy settings on each request rather than retaining old public props.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: UsernamePageProps): Promise<Metadata> {
  const { username: rawUsername } = await params;
  const username = profileUsername(rawUsername);
  if (!username) notFound();
  const session = await getServerSession(authOptions);
  
  // Find user by username and get their studio profile data
  // Don't filter by status - let the main component handle permission checks
  const user = await db.users.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
    select: {
      username: true,
      display_name: true,
      status: true,
      deletion_status: true,
      ...publicMembershipSelect,
      user_metadata: {
        where: { key: 'custom_meta_title' },
        select: {
          value: true,
        },
      },
      studio_profiles: {
        // Remove status filter - load all profiles for metadata generation
        select: {
          name: true,
          description: true,
          short_about: true,
          about_me: true,
          city: true,
          phone: true,
          x_url: true,
          status: true, // Need to check status for robots indexing control
          is_profile_visible: true, // Need to check visibility for robots indexing control
          studio_studio_types: {
            select: {
              studio_type: true,
            },
          },
          studio_images: {
            take: 1,
            orderBy: { sort_order: 'asc' },
            select: {
              image_url: true,
            },
          },
        },
      },
    },
  });

  if (!user) {
    notFound();
  }

  const baseUrl = getBaseUrl();
  const canonicalUsername = user.username ?? username;
  const pageUrl = `${baseUrl}/${canonicalUsername}`;
  const savedStudio = getPrimaryRelationItem(user.studio_profiles);
  const publicTier = (await resolvePublicTiers([user])).get(user.id) ?? effectivePublicTier(user);
  const studio = savedStudio ? applyPublicTierLimits(savedStudio, publicTier) : null;
  const isOwner = session?.user?.id === user.id;
  const isAdmin = session?.user?.role === 'ADMIN';
  const canPreviewPrivateStudio = isOwner || isAdmin;

  if (!studio) {
    const profileName = user.display_name?.trim() || canonicalUsername;
    const shouldIndexUserProfile = user.status === 'ACTIVE';
    const description = `${profileName} profile on ${SITE_NAME}.`;

    if (!shouldIndexUserProfile) {
      return buildNonPublicProfileMetadata(`${profileName} - ${SITE_NAME}`, description);
    }

    return {
      title: `${profileName} - ${SITE_NAME}`,
      description,
      robots: buildRobotsMetadata(shouldIndexUserProfile),
      alternates: {
        canonical: pageUrl,
      },
      openGraph: {
        title: `${profileName} - ${SITE_NAME}`,
        description,
        type: 'profile',
        url: pageUrl,
        siteName: SITE_NAME,
      },
    };
  }

  // Determine if profile should be indexed by search engines
  // Only index if profile is ACTIVE and visible to public
  const shouldIndex = user.status === 'ACTIVE' && user.deletion_status === 'ACTIVE' && studio.status === 'ACTIVE' && studio.is_profile_visible === true;
  if (!shouldIndex && !canPreviewPrivateStudio) {
    notFound();
  }

  // Construct the full page URL
  // Use short_about if available, otherwise fall back to description
  const description = studio?.short_about || studio.description?.substring(0, 160) || `${studio.name} recording studio`;

  // Location-aware description
  const locationSuffix = studio.city ? ` in ${studio.city}` : '';
  const fullDescription = description.endsWith('.') ? description : `${description}.`;
  const seoDescription = `${fullDescription} Professional voiceover recording studio${locationSuffix}. Book now for your next project.`;

  // Use first image or fallback to logo
  const ogImage = studio.studio_images?.[0]?.image_url || `${baseUrl}/images/voiceover-studio-finder-logo-black-BIG-1.png`;

  // Check if user has X (formerly Twitter) handle
  const hasTwitter = studio?.x_url && studio.x_url.trim().length > 0;

  // Enhanced keywords with location
  const locationKeywords = studio.city ? `${studio.city} recording studio, ${studio.city} voiceover studio, ` : '';
  const keywords = `${locationKeywords}recording studio, ${studio.name}, voiceover, audio production, professional studio, ${studio.city || ''}`;

  const studioTypes = (studio as any)?.studio_studio_types
    ?.map((t: any) => t?.studio_type)
    .filter(Boolean) as string[] | undefined;

  const primaryTypePriority = ['RECORDING', 'HOME', 'PODCAST', 'VO_COACH', 'AUDIO_PRODUCER', 'VOICEOVER'];
  const primaryStudioType =
    (studioTypes && primaryTypePriority.find((p) => studioTypes.includes(p))) ||
    (studioTypes && studioTypes[0]) ||
    null;

  // Check for custom meta title from user metadata, otherwise use auto-generated
  const customMetaTitle = publicTier === 'PREMIUM' ? user.user_metadata?.[0]?.value?.trim() : undefined;
  const metaTitle = customMetaTitle || buildProfileMetaTitle({
    studioName: studio.name,
    primaryStudioType,
    city: studio.city,
  });

  if (!shouldIndex) {
    return buildNonPublicProfileMetadata(metaTitle, seoDescription.substring(0, 160));
  }

  const metadata: Metadata = {
    title: metaTitle,
    description: seoDescription.substring(0, 160),
    keywords: keywords,
    authors: [{ name: studio.name }],
    creator: studio.name,
    publisher: SITE_NAME,
    robots: buildRobotsMetadata(true),
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      title: metaTitle,
      description: seoDescription.substring(0, 160),
      type: 'website',
      url: pageUrl,
      siteName: SITE_NAME,
      locale: 'en_GB',
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: `${studio.name} - Professional Recording Studio${locationSuffix}`,
        },
      ],
    },
  };

  // Only add Twitter/X metadata if user has an X handle
  if (hasTwitter && studio.x_url) {
    metadata.twitter = {
      card: 'summary_large_image',
      title: metaTitle,
      description: seoDescription.substring(0, 160),
      images: [ogImage],
      creator: studio.x_url,
    };
  }

  return metadata;
}

export default async function UsernamePage({ params }: UsernamePageProps) {
  const { username: rawUsername } = await params;
  const username = profileUsername(rawUsername);
  if (!username) notFound();

  // Get session first to check if viewer is owner or admin
  const session = await getServerSession(authOptions);

  // Find user by username and get their studio profile with metadata
  // Don't filter by status yet - we'll handle that after checking permissions
  const user = await db.users.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
    include: {
      subscriptions: publicMembershipSelect.subscriptions,
      studio_profiles: {
        // Remove status filter - load all profiles for permission check
        include: {
          users: {
            select: {
              id: true,
              display_name: true,
              username: true,
              avatar_url: true,
              email: true,
              last_login: true,
            },
          },
          studio_services: {
            select: {
              service: true,
            },
          },
          studio_studio_types: {
            select: {
              studio_type: true,
            },
          },
          studio_images: {
            orderBy: { sort_order: 'asc' },
          },
          reviews: {
            where: { status: 'APPROVED' },
            select: {
              id: true,
              rating: true,
              content: true,
              is_anonymous: true,
              created_at: true,
              users_reviews_reviewer_idTousers: {
                select: {
                  display_name: true,
                  avatar_url: true,
                },
              },
            },
            orderBy: { created_at: 'desc' },
            take: 10,
          },
          _count: {
            select: {
              reviews: {
                where: { status: 'APPROVED' },
              },
            },
          },
        },
      },
    },
  });

  if (!user) {
    notFound();
  }

  // Canonicalize casing/whitespace to the stored username to avoid duplicates and "not found" on mixed casing.
  // Use case-insensitive comparison since the query uses case-insensitive search
  if (user.username && username.toLowerCase() !== user.username.toLowerCase()) {
    redirect(`/${encodeURIComponent(user.username)}`);
  }

  const isOwner = session?.user?.id === user.id;
  const isAdmin = session?.user?.role === 'ADMIN';
  const canPreviewPrivateStudio = isOwner || isAdmin;
  const studioProfile = getPrimaryRelationItem(user.studio_profiles);
  
  if (studioProfile) {
    const studio = applyPublicTierLimits(studioProfile, (await resolvePublicTiers([user])).get(user.id) ?? effectivePublicTier(user));
    
    if (!studio) {
      return <div>Studio not found</div>;
    }

    if ((user.status !== 'ACTIVE' || user.deletion_status !== 'ACTIVE' || user.deletion_requested_at || user.deletion_scheduled_for || studio.admin_review || studio.status !== 'ACTIVE' || studio.is_profile_visible === false || studio.studio_studio_types.length === 0) && !canPreviewPrivateStudio) {
      notFound();
    }

    // Calculate average rating
    const averageRating = studio.reviews.length > 0
      ? studio.reviews.reduce((sum: number, review: { rating: number }) => sum + review.rating, 0) / studio.reviews.length
      : 0;

    // Get base URL from environment or use default
    const baseUrl = getBaseUrl();
    const pageUrl = `${baseUrl}/${user.username}`;

    // Get description from studio profile with fallback and content safeguard
    let businessDescription = studio.about || 
                              studio.short_about || 
                              studio.description || 
                              '';
    
    // Content safeguard: Ensure minimum unique content for SEO
    // If description is too short, supplement with contextual information
    const descriptionWordCount = businessDescription.split(/\s+/).length;
    if (descriptionWordCount < 50) {
      const locationContext = studio.city ? ` located in ${studio.city}` : '';
      const servicesContext = studio.studio_services?.length > 0 
        ? ` Offering ${studio.studio_services.map((s: { service: string }) => s.service.toLowerCase()).join(', ')}`
        : '';
      const isVoiceoverArtist = studio.studio_studio_types?.some((t: { studio_type: string }) => t.studio_type === 'VOICEOVER');
      const typesContext = studio.studio_studio_types?.length > 0
        ? isVoiceoverArtist
          ? '. Professional voiceover talent available for recording sessions, commercial voice work, and audio production'
          : `. This ${studio.studio_studio_types.map((t: { studio_type: string }) => t.studio_type.toLowerCase()).join(' and ')} is ideal for voiceover professionals`
        : '';
      
      const supplementalContent = isVoiceoverArtist
        ? `Professional voiceover artist${locationContext}.${servicesContext}${typesContext}. Contact to discuss your project requirements and availability.`
        : `Professional voiceover recording studio${locationContext}.${servicesContext}${typesContext}. Equipped for high-quality audio production and voice recording sessions. Contact us to discuss your project requirements and book a session.`;
      
      businessDescription = businessDescription 
        ? `${businessDescription} ${supplementalContent}`
        : supplementalContent;
    }
    
    // Fallback if still empty
    if (!businessDescription.trim()) {
      const hasVoiceoverType = studio.studio_studio_types?.some((t: { studio_type: string }) => t.studio_type === 'VOICEOVER');
      businessDescription = hasVoiceoverType
        ? 'Professional voiceover artist available for hire in the UK.'
        : 'Voiceover recording studio available for hire in the UK.';
    }

    // Parse address for structured data
    const publicLocation = publicProfileLocation(studio);
    const fullAddress = publicLocation.full_address;
    const addressParts = fullAddress.split(',').map((part: string) => part.trim()).filter((part: string) => part.length > 0);
    
    // Extract city and postal code if available
    const cityName = studio.city || (addressParts.length > 1 ? addressParts[addressParts.length - 2] : '');
    const lastPart = addressParts.length > 0 ? addressParts[addressParts.length - 1] : '';
    const postalCode = lastPart && typeof lastPart === 'string' ? (lastPart.match(/[A-Z]{1,2}\d{1,2}\s?\d[A-Z]{2}/)?.[0] || '') : '';
    
    // Get phone number from studio profile
    const phoneNumber = studio.phone || undefined;
    
    // Build sameAs array with available social media and website URLs
    const sameAsLinks = [
      studio.website_url,
      studio.facebook_url,
      studio.x_url,
      studio.linkedin_url,
      studio.instagram_url,
      studio.youtube_url,
      studio.soundcloud_url,
      studio.tiktok_url,
      studio.threads_url,
      studio.vimeo_url,
      studio.bluesky_url,
    ].filter((url): url is string => !!url && url.trim().length > 0);
    
    // Generate structured data for SEO (LocalBusiness schema)
    const structuredData = {
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      additionalType: 'https://schema.org/RecordingStudio',
      '@id': pageUrl,
      name: studio.name,
      description: businessDescription,
      url: pageUrl,
      telephone: phoneNumber,
      address: fullAddress ? {
        '@type': 'PostalAddress',
        streetAddress: addressParts[0] || fullAddress,
        addressLocality: cityName,
        addressRegion: 'England',
        postalCode: postalCode,
        addressCountry: 'GB',
      } : undefined,
      geo: publicLocation.show_exact_location && publicLocation.latitude !== null ? {
        '@type': 'GeoCoordinates',
        latitude: publicLocation.latitude,
        longitude: publicLocation.longitude,
      } : undefined,
      hasMap: publicLocation.show_directions && publicLocation.latitude !== null
        ? `https://www.google.com/maps?q=${publicLocation.latitude},${publicLocation.longitude}`
        : undefined,
      areaServed: {
        '@type': 'AdministrativeArea',
        name: 'United Kingdom',
      },
      aggregateRating: studio.reviews.length > 0 ? {
        '@type': 'AggregateRating',
        ratingValue: averageRating.toFixed(1),
        reviewCount: studio.reviews.length,
        bestRating: 5,
        worstRating: 1,
      } : undefined,
      review: studio.reviews.slice(0, 5).map((review: { rating: number; content: string | null; created_at: Date; users_reviews_reviewer_idTousers: { display_name: string } }) => ({
        '@type': 'Review',
        reviewRating: {
          '@type': 'Rating',
          ratingValue: review.rating,
          bestRating: 5,
          worstRating: 1,
        },
        author: {
          '@type': 'Person',
          name: review.users_reviews_reviewer_idTousers.display_name,
        },
        reviewBody: review.content,
        datePublished: review.created_at.toISOString(),
      })),
      // Use ImageObject for primary image
      image: studio.studio_images[0] ? {
        '@type': 'ImageObject',
        url: studio.studio_images[0].image_url,
        caption: studio.studio_images[0].alt_text || `${studio.name} recording studio`,
      } : undefined,
      priceRange: '££',
      openingHoursSpecification: {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        opens: '09:00',
        closes: '18:00',
        description: 'By appointment - contact studio for availability',
      },
      sameAs: sameAsLinks.length > 0 ? sameAsLinks : undefined,
      knowsAbout: ['Voiceover Recording', 'Audio Production', 'Sound Engineering', 'Voice Recording'],
      slogan: studio.short_about || undefined,
    };
    
    // BreadcrumbList schema for navigation
    const breadcrumbSchema = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: baseUrl,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Studios',
          item: `${baseUrl}/studios`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: studio.name,
          item: pageUrl,
        },
      ],
    };

    // Remove undefined values from structured data
    const tempData = JSON.parse(JSON.stringify(structuredData, (_key, value) => 
      value === undefined ? null : value
    ));
    Object.keys(tempData).forEach(key => 
      tempData[key] === null && delete tempData[key]
    );

    // Ensure @context is the first property for Google compliance
    const cleanedStructuredData = {
      '@context': 'https://schema.org',
      ...Object.fromEntries(
        Object.entries(tempData).filter(([key]) => key !== '@context')
      )
    };

    // Clean breadcrumb schema (no undefined values)
    const cleanedBreadcrumbSchema = JSON.parse(
      JSON.stringify(breadcrumbSchema, (_key, value) => value === undefined ? null : value)
    );
    Object.keys(cleanedBreadcrumbSchema).forEach(key => 
      cleanedBreadcrumbSchema[key] === null && delete cleanedBreadcrumbSchema[key]
    );

    return (
      <>
        {/* LocalBusiness structured data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(cleanedStructuredData) }}
        />
        {/* BreadcrumbList structured data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(cleanedBreadcrumbSchema) }}
        />
        <ModernStudioProfileV3 
          isAdminViewer={isAdmin}
          previewMode={!studio.is_profile_visible || studio.status !== 'ACTIVE'}
          studio={({
            ...((): Omit<typeof studio, 'website_url' | 'phone' | 'latitude' | 'longitude' | 'studio_images' | 'reviews' | 'users' | 'studio_studio_types'> => {
              const { website_url: _, phone: __, latitude: ___, longitude: ____, studio_images: _____, reviews: ______, users: _______, studio_studio_types: ________, ...rest } = studio;
              return rest as any;
            })(),
            description: studio.description || '',
            full_address: publicLocation.full_address,
            abbreviated_address: null,
            location: studio.city || null,
            admin_review: studio.admin_review ?? false,
            studio_studio_types: studio.studio_studio_types && studio.studio_studio_types.length > 0 
              ? studio.studio_studio_types.map((st: { studio_type: string }) => st.studio_type) 
              : [],
            owner: {
              ...studio.users,
              avatar_url: studio.users.avatar_url || '',
              profile: {
                studio_name: studio.name,
                last_name: studio.last_name,
                phone: studio.phone,
                about: studio.about,
                about_me: studio.about_me,
                short_about: studio.short_about,
                location: studio.city || null,
                rate_tier_1: studio.rate_tier_1,
                rate_tier_2: studio.rate_tier_2,
                rate_tier_3: studio.rate_tier_3,
                show_rates: studio.show_rates,
                facebook_url: studio.facebook_url,
                x_url: studio.x_url,
                linkedin_url: studio.linkedin_url,
                instagram_url: studio.instagram_url,
                youtube_url: studio.youtube_url,
                tiktok_url: studio.tiktok_url,
                threads_url: studio.threads_url,
                soundcloud_url: studio.soundcloud_url,
                vimeo_url: studio.vimeo_url,
                bluesky_url: studio.bluesky_url,
                is_featured: studio.is_featured,
                is_spotlight: studio.is_spotlight,
                verification_level: studio.verification_level,
                home_studio_description: studio.home_studio_description,
                equipment_list: studio.equipment_list,
                services_offered: studio.services_offered,
                show_email: studio.show_email,
                show_phone: studio.show_phone,
                show_address: publicLocation.show_address,
                show_directions: publicLocation.show_directions,
                use_coordinates_for_map: studio.use_coordinates_for_map,
                // Connection types
                connection1: studio.connection1,
                connection2: studio.connection2,
                connection3: studio.connection3,
                connection4: studio.connection4,
                connection5: studio.connection5,
                connection6: studio.connection6,
                connection7: studio.connection7,
                connection8: studio.connection8,
                connection9: studio.connection9,
                connection10: studio.connection10,
                connection11: studio.connection11,
                connection12: studio.connection12,
                custom_connection_methods: studio.custom_connection_methods,
              },
            },
            updated_at: studio.updated_at ? new Date(studio.updated_at).toISOString() : null,
            last_login: studio.users.last_login ? new Date(studio.users.last_login).toISOString() : null,
            ...(studio.website_url ? { website_url: studio.website_url } : {}),
            ...(studio.phone ? { phone: studio.phone } : {}),
            ...(publicLocation.latitude !== null ? { latitude: publicLocation.latitude } : {}),
            ...(publicLocation.longitude !== null ? { longitude: publicLocation.longitude } : {}),
            show_exact_location: publicLocation.show_exact_location,
            studio_images: studio.studio_images.map((img: { id: string; image_url: string; sort_order: number | null; alt_text: string | null }) => ({
              id: img.id,
              image_url: img.image_url,
              sort_order: img.sort_order,
              alt_text: img.alt_text,
            })),
            reviews: studio.reviews.map((review: { id: string; rating: number; content: string | null; created_at: Date; users_reviews_reviewer_idTousers: { display_name: string } }) => ({
              id: review.id,
              rating: review.rating,
              content: review.content || '',
              created_at: review.created_at,
              reviewer: {
                display_name: review.users_reviews_reviewer_idTousers.display_name,
              },
            })),
            averageRating,
          }) as any}
        />
      </>
    );
  } else {
    // Show enhanced user profile
    return (
      <div className="min-h-screen bg-gray-50 py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <EnhancedUserProfile user={user as any} />
        </div>
      </div>
    );
  }
}
