import { Metadata } from 'next';
import { requireRole } from '@/lib/auth-guards';
import { Role, UserStatus } from '@prisma/client';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { db } from '@/lib/db';
import { getVisitorSummary } from '@/lib/vercel-analytics';
import { analyticsRanges, utcDates } from '@/lib/analytics/ranges';
import { paymentReport, settledStatuses, studioCounts, studioTypeReport } from '@/lib/admin/dashboard-report';

export const metadata: Metadata = {
  title: 'Admin Dashboard - Voiceover Studio Finder',
  description: 'Manage users, studios, reviews, and platform settings',
};

export default async function AdminPage() {
  // Ensure user has admin permissions
  await requireRole(Role.ADMIN);

  const now = new Date();
  const reportRange = analyticsRanges(now);
  const settled = { status: { in: [...settledStatuses] }, created_at: { lt: now } };

  // Fetch dashboard statistics
  const [
    totalUsers,
    studioGroups,
    verifiedStudios,
    featuredStudios,
    activeUsers30d,
    paymentGroups,
    pendingReservations,
    expiredReservations,
    totalSuggestions,
    openSuggestions,
  ] = await Promise.all([
    // Total registered users
    db.users.count(),
    
    db.studio_profiles.groupBy({ by: ['status', 'is_profile_visible'], _count: true }),
    
    // Verified studios
    db.studio_profiles.count({ where: { is_verified: true } }),
    
    // Featured studios
    db.studio_profiles.count({ where: { is_featured: true } }),
    
    // Active users in last 30 days (based on updated_at)
    db.users.count({
      where: {
        updated_at: {
          gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        },
      },
    }),
    
    db.payments.groupBy({
      by: ['currency'],
      where: settled,
      _sum: { amount: true, refunded_amount: true },
    }),
    
    // Pending reservations
    db.users.count({ where: { status: UserStatus.PENDING } }),
    
    // Expired reservations
    db.users.count({ where: { status: UserStatus.EXPIRED } }),
    
    // Total suggestions
    db.support_tickets.count({ where: { type: 'SUGGESTION' } }),
    
    // Open suggestions
    db.support_tickets.count({
      where: {
        type: 'SUGGESTION',
        status: {
          in: ['OPEN', 'IN_PROGRESS'],
        },
      },
    }),
  ]);

  // Fetch insights data for charts
  const [
    locationData,
    studioTypesData,
    signupsLast30d,
    paymentsLast30d,
  ] = await Promise.all([
    // Location/country distribution
    db.studio_profiles.findMany({
      where: {
        location: { not: null },
        status: 'ACTIVE',
      },
      select: { location: true },
    }),

    // Studio types distribution - get all studio types with studio IDs to calculate combinations
    db.studio_studio_types.findMany({
      select: {
        studio_id: true,
        studio_type: true,
      },
    }),

    // Signups in last 30 days (for trend chart)
    db.users.findMany({
      where: {
        created_at: {
          gte: reportRange.days30,
          lt: now,
        },
      },
      select: { created_at: true },
    }),

    // Payments in last 30 days (for trend chart)
    db.payments.findMany({
      where: {
        ...settled,
        created_at: {
          gte: reportRange.days30,
          lt: now,
        },
      },
      select: { 
        created_at: true,
        amount: true,
        currency: true,
        refunded_amount: true,
      },
    }),
  ]);

  // Aggregate location data (top 4 + other for pie chart)
  const locationMap = new Map<string, number>();
  locationData.forEach(profile => {
    const loc = profile.location?.trim();
    if (loc) {
      locationMap.set(loc, (locationMap.get(loc) || 0) + 1);
    }
  });
  const sortedLocations = Array.from(locationMap.entries())
    .sort((a, b) => b[1] - a[1]);
  const top4Locations = sortedLocations.slice(0, 4);
  const otherLocationsCount = sortedLocations.slice(4).reduce((sum, [, count]) => sum + count, 0);
  const locationStats = top4Locations.map(([name, count]) => ({ name, count }));
  if (otherLocationsCount > 0) {
    locationStats.push({ name: 'Other', count: otherLocationsCount });
  }

  const { studioTypeStats, studioTypeCombinationsStats } = studioTypeReport(studioTypesData);

  // Signups per day (last 30 days)
  const signupsByDay = new Map<string, number>();
  // Initialize exactly 30 UTC dates with 0
  for (const dateKey of utcDates(30, now)) {
    signupsByDay.set(dateKey, 0);
  }
  // Fill in actual signup counts
  signupsLast30d.forEach(user => {
    const dateKey = user.created_at.toISOString().split('T')[0]!;
    signupsByDay.set(dateKey, (signupsByDay.get(dateKey) || 0) + 1);
  });
  const signupTrend = Array.from(signupsByDay.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({
    date,
    count,
  }));

  const payments = paymentReport(paymentGroups, paymentsLast30d, now);

  // Fetch recent activity data
  const [
    recentUsers,
    recentPayments,
    recentStudios,
    recentReviews,
    usersWithCustomConnections,
    customConnectionsList,
  ] = await Promise.all([
    // Recent users (last 20) with studio info
    db.users.findMany({
      take: 20,
      orderBy: { created_at: 'desc' },
      select: {
        id: true,
        email: true,
        username: true,
        display_name: true,
        status: true,
        created_at: true,
        studio_profiles: {
          select: {
            id: true,
            name: true,
            city: true,
            status: true,
            is_verified: true,
            is_featured: true,
          },
        },
      },
    }),

    // Recent payments (last 15) with user info
    db.payments.findMany({
      take: 15,
      orderBy: { created_at: 'desc' },
      where: settled,
      select: {
        id: true,
        amount: true,
        refunded_amount: true,
        currency: true,
        created_at: true,
        users: {
          select: {
            id: true,
            username: true,
            display_name: true,
          },
        },
      },
    }),

    // Recent studio updates (last 15)
    db.studio_profiles.findMany({
      take: 15,
      orderBy: { updated_at: 'desc' },
      select: {
        id: true,
        name: true,
        city: true,
        status: true,
        is_verified: true,
        is_featured: true,
        updated_at: true,
        created_at: true,
        users: {
          select: {
            username: true,
            display_name: true,
          },
        },
      },
    }),

    // Recent reviews (last 10)
    db.reviews.findMany({
      take: 10,
      orderBy: { created_at: 'desc' },
      select: {
        id: true,
        rating: true,
        content: true,
        created_at: true,
        studio_profiles: {
          select: {
            name: true,
          },
        },
        users_reviews_reviewer_idTousers: {
          select: {
            username: true,
            display_name: true,
          },
        },
      },
    }),

    // Studios with custom connections
    db.studio_profiles.findMany({
      where: {
        custom_connection_methods: {
          isEmpty: false,
        },
      },
      select: {
        custom_connection_methods: true,
        name: true,
        updated_at: true,
        users: {
          select: {
            username: true,
            display_name: true,
          },
        },
      },
      orderBy: {
        updated_at: 'desc',
      },
      take: 20,
    }),

    // Get all unique custom connection methods
    db.studio_profiles.findMany({
      where: {
        custom_connection_methods: {
          isEmpty: false,
        },
      },
      select: {
        custom_connection_methods: true,
      },
    }),
  ]);

  // Fetch Vercel Analytics visitor summary (non-blocking – falls back to null)
  const visitorResult = await getVisitorSummary(now);
  const visitors24h = visitorResult.ok ? visitorResult.data.visitors24h : null;
  const visitors7d = visitorResult.ok ? visitorResult.data.visitors7d : null;

  // Aggregate custom connections
  const customConnectionsMap = new Map<string, number>();
  customConnectionsList.forEach(profile => {
    profile.custom_connection_methods.forEach(method => {
      if (method && method.trim()) {
        customConnectionsMap.set(method.trim(), (customConnectionsMap.get(method.trim()) || 0) + 1);
      }
    });
  });
  const customConnectionsStats = Array.from(customConnectionsMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  const stats = {
    totalUsers,
    ...studioCounts(studioGroups),
    verifiedStudios,
    featuredStudios,
    activeUsers30d,
    pendingReservations,
    totalReservations: pendingReservations + expiredReservations,
    totalSuggestions,
    openSuggestions,
    visitors24h,
    visitors7d,
  };

  return (
    <AdminDashboard 
      stats={stats}
      insights={{
        customConnectionsStats,
        locationStats,
        studioTypeStats,
        studioTypeCombinationsStats,
        signupTrend,
        payments,
      }}
      recentActivity={{
        users: recentUsers.map(user => ({
          ...user,
          studio_profiles: user.studio_profiles ? [user.studio_profiles] : null,
        })),
        payments: recentPayments,
        studios: recentStudios,
        reviews: recentReviews,
        customConnections: usersWithCustomConnections,
        customConnectionsStats,
      }}
    />
  );
}
