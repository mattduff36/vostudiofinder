'use client';

import { useState } from 'react';
import { 
  Users, 
  CheckCircle,
  Sparkles,
  Activity,
  Clock,
  CreditCard,
  Lightbulb,
  Building2,
  Star,
  Link as LinkIcon,
  ChevronDown,
  StickyNote,
  Eye
} from 'lucide-react';
import Link from 'next/link';
import { AdminTabs } from './AdminTabs';
import { AdminInsights, type InsightsData } from './AdminInsights';
import { formatPayment } from '@/lib/admin/dashboard-report';
import { AdminStickyNotes } from './AdminStickyNotes';
import { Button } from '@/components/ui/Button';

interface RecentActivityData {
  users: Array<{
    id: string;
    email: string;
    username: string;
    display_name: string;
    status: string;
    created_at: Date;
    studio_profiles: Array<{
      id: string;
      name: string;
      city: string;
      status: string;
      is_verified: boolean;
      is_featured: boolean;
    }> | null;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    refunded_amount: number;
    currency: string;
    created_at: Date;
    users: {
      id: string;
      username: string;
      display_name: string;
    };
  }>;
  studios: Array<{
    id: string;
    name: string;
    city: string;
    status: string;
    is_verified: boolean;
    is_featured: boolean;
    updated_at: Date;
    created_at: Date;
    users: {
      username: string;
      display_name: string;
    };
  }>;
  reviews: Array<{
    id: string;
    rating: number;
    content: string | null;
    created_at: Date;
    studio_profiles: {
      name: string;
    };
    users_reviews_reviewer_idTousers: {
      username: string;
      display_name: string;
    };
  }>;
  customConnections: Array<{
    custom_connection_methods: string[];
    name: string;
    updated_at: Date;
    users: {
      username: string;
      display_name: string;
    };
  }>;
  customConnectionsStats: Array<[string, number]>;
}

interface AdminDashboardProps {
  stats: {
    totalUsers: number;
    totalStudios: number;
    activeStudios: number;
    activeVisible: number;
    activeHidden: number;
    visibleStudios: number;
    hiddenStudios: number;
    verifiedStudios: number;
    featuredStudios: number;
    activeUsers30d: number;
    pendingReservations: number;
    totalReservations: number;
    totalSuggestions: number;
    openSuggestions: number;
    visitors24h: number | null;
    visitors7d: number | null;
  };
  insights: InsightsData;
  recentActivity: RecentActivityData;
}

export function AdminDashboard({ stats, insights, recentActivity }: AdminDashboardProps) {
  // State for managing visible activity items
  const [visibleItems, setVisibleItems] = useState(10);
  // State for sticky notes modal
  const [isStickyNotesOpen, setIsStickyNotesOpen] = useState(false);

  // Handler to show more items
  const handleShowMore = () => {
    setVisibleItems(prev => prev + 10);
  };

  const statCards = [
    {
      title: 'Total Users',
      value: stats.totalUsers.toLocaleString(),
      subtitle: 'Registered accounts',
      icon: Users,
      color: 'bg-blue-500',
      href: '/admin/studios',
    },
    {
      title: 'Total Studios',
      value: stats.totalStudios.toLocaleString(),
      subtitle: `${stats.activeStudios} active · ${stats.activeVisible} visible, ${stats.activeHidden} hidden`,
      icon: Building2,
      color: 'bg-green-500',
      href: '/admin/studios',
    },
    {
      title: 'Verified Studios',
      value: stats.verifiedStudios.toLocaleString(),
      subtitle: stats.totalStudios > 0 
        ? `${Math.round((stats.verifiedStudios / stats.totalStudios) * 100)}% of total`
        : 'verified accounts',
      icon: CheckCircle,
      color: 'bg-purple-500',
      href: '/admin/studios?filter=verified',
    },
    {
      title: 'Featured Studios',
      value: stats.featuredStudios.toLocaleString(),
      subtitle: stats.totalStudios > 0
        ? `${Math.round((stats.featuredStudios / stats.totalStudios) * 100)}% of total`
        : 'homepage highlights',
      icon: Sparkles,
      color: 'bg-yellow-500',
      href: '/admin/studios?filter=featured',
    },
    {
      title: 'Pending Reservations',
      value: stats.pendingReservations.toLocaleString(),
      subtitle: `${stats.totalReservations} total`,
      icon: Clock,
      color: 'bg-orange-500',
      href: '/admin/reservations',
    },
    {
      title: 'New Suggestions',
      value: stats.openSuggestions.toLocaleString(),
      subtitle: `${stats.totalSuggestions} total`,
      icon: Lightbulb,
      color: 'bg-yellow-500',
      href: '/admin/suggestions',
    },
    {
      title: 'Updated Accounts (30d)',
      value: stats.activeUsers30d.toLocaleString(),
      subtitle: stats.totalUsers > 0
        ? `${Math.round((stats.activeUsers30d / stats.totalUsers) * 100)}% of total`
        : 'accounts updated in 30 days',
      icon: Activity,
      color: 'bg-teal-500',
      href: '/admin/studios',
    },
    {
      title: 'Visitors (24h)',
      value: stats.visitors24h !== null ? stats.visitors24h.toLocaleString() : 'Unavailable',
      subtitle: stats.visitors7d !== null
        ? `${stats.visitors7d.toLocaleString()} daily visitor IDs (7 UTC dates)`
        : 'Visitor metrics unavailable',
      icon: Eye,
      color: 'bg-indigo-500',
      href: '/admin/analytics',
    },
  ];

  // Get relative time
  function getRelativeTime(date: Date): string {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    
    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
    });
  }

  // Build unified activity feed with rich details
  const activities: Array<{
    id: string;
    type: 'user' | 'payment' | 'studio' | 'review' | 'custom_connection';
    icon: typeof Users;
    color: string;
    bgColor: string;
    title: string;
    description: string;
    metadata?: string;
    href?: string;
    timestamp: Date;
  }> = [];

  // Add user activities with rich context
  recentActivity.users.forEach(user => {
    const studio = user.studio_profiles?.[0];
    const hasStudio = !!studio;
    const isActive = user.status === 'ACTIVE';
    const city = studio?.city || 'Unknown location';
    
    let description = `@${user.username} (${user.display_name})`;
    if (hasStudio) {
      description += ` joined from ${city}`;
      if (studio.is_verified) description += ' • Verified studio';
      if (studio.is_featured) description += ' • Featured';
      if (studio.status === 'ACTIVE') description += ' • Active';
    } else if (isActive) {
      description += ` joined • ${user.status} status`;
    } else {
      description += ` joined • ${user.status}`;
    }

    activities.push({
      id: `user-${user.id}`,
      type: 'user',
      icon: Users,
      color: 'text-blue-600',
      bgColor: 'bg-blue-100',
      title: 'New User Registration',
      description,
      ...(hasStudio && studio ? { metadata: studio.name } : {}),
      timestamp: user.created_at,
    });
  });

  // Add payment activities
  recentActivity.payments.forEach(payment => {
    activities.push({
      id: `payment-${payment.id}`,
      type: 'payment',
      icon: CreditCard,
      color: 'text-green-600',
      bgColor: 'bg-green-100',
      title: payment.refunded_amount ? 'Payment with refund' : 'Payment Received',
      href: `/admin/payments/${encodeURIComponent(payment.id)}`,
      description: `${formatPayment(payment.amount, payment.currency)} gross from @${payment.users.username} (${payment.users.display_name})` +
        (payment.refunded_amount ? ` · ${formatPayment(payment.refunded_amount, payment.currency)} refunded` : ''),
      timestamp: payment.created_at,
    });
  });

  // Add studio update activities
  recentActivity.studios.forEach(studio => {
    const isNew = studio.created_at.getTime() === studio.updated_at.getTime();
    const updates: string[] = [];
    
    if (studio.is_verified) updates.push('verified');
    if (studio.is_featured) updates.push('featured');
    if (studio.status === 'ACTIVE') updates.push('active');
    
    const updateText = updates.length > 0 ? ` • ${updates.join(', ')}` : '';
    
    activities.push({
      id: `studio-${studio.id}`,
      type: 'studio',
      icon: Building2,
      color: 'text-purple-600',
      bgColor: 'bg-purple-100',
      title: isNew ? 'New Studio Created' : 'Studio Updated',
      description: `${studio.name} by @${studio.users.username}${studio.city ? ` • ${studio.city}` : ''}${updateText}`,
      timestamp: studio.updated_at,
    });
  });

  // Add review activities
  recentActivity.reviews.forEach(review => {
    const stars = '⭐'.repeat(review.rating);
    activities.push({
      id: `review-${review.id}`,
      type: 'review',
      icon: Star,
      color: 'text-yellow-600',
      bgColor: 'bg-yellow-100',
      title: 'New Review',
      description: `${stars} ${review.rating}-star review for ${review.studio_profiles.name} by @${review.users_reviews_reviewer_idTousers.username}`,
      timestamp: review.created_at,
    });
  });

  // Add custom connection activities (most recent 10)
  recentActivity.customConnections.slice(0, 10).forEach(studio => {
    const methods = studio.custom_connection_methods.filter(m => m && m.trim());
    if (methods.length > 0) {
      activities.push({
        id: `custom-${studio.users.username}-${studio.updated_at.getTime()}`,
        type: 'custom_connection',
        icon: LinkIcon,
        color: 'text-indigo-600',
        bgColor: 'bg-indigo-100',
        title: 'Studio with Custom Connections Updated',
        description: `${studio.name} by @${studio.users.username} currently lists: ${methods.join(', ')}`,
        timestamp: studio.updated_at,
      });
    }
  });

  // Sort by timestamp (keep all, we'll slice based on visibleItems)
  const sortedActivities = activities
    .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  
  // Get visible activities based on current state
  const visibleActivities = sortedActivities.slice(0, visibleItems);
  const hasMoreItems = sortedActivities.length > visibleItems;

  return (
    <>
      <AdminTabs activeTab="overview" />

      <div className="px-4 py-4 md:p-8 min-h-screen">
        <div className="max-w-7xl mx-auto">
          {/* Header */}
          <div className="mb-4 md:mb-8 flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <h1 className="text-xl md:text-3xl font-bold text-gray-900">Admin Dashboard</h1>
              <p className="text-gray-600 mt-0.5 md:mt-2 text-xs md:text-base hidden sm:block">
                Overview of platform statistics and recent activity
              </p>
            </div>
            
            {/* Sticky Notes Button */}
            <button
              onClick={() => setIsStickyNotesOpen(true)}
              className="flex items-center justify-center space-x-1.5 md:space-x-2 px-3 md:px-4 py-2 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors shadow-sm flex-shrink-0"
              aria-label="Open sticky notes"
            >
              <StickyNote className="w-4 h-4 md:w-5 md:h-5 text-gray-600" />
              <span className="text-xs md:text-sm font-medium text-gray-700">Notes</span>
            </button>
          </div>

          <div className="space-y-4 md:space-y-8">
            {/* Stats Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
              {statCards.map((stat, index) => (
                <Link
                  key={index}
                  href={stat.href}
                  className="bg-white rounded-lg shadow p-3 md:p-6 block hover:shadow-md hover:ring-2 hover:ring-[#fecaca] transition-all"
                >
                  <div className="flex items-center justify-between mb-2 md:mb-4">
                    <div className={`p-2 md:p-3 ${stat.color} rounded-lg`}>
                      <stat.icon className="w-4 h-4 md:w-6 md:h-6 text-white" />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs md:text-sm font-medium text-gray-600">{stat.title}</p>
                    <p className="text-xl md:text-3xl font-bold text-gray-900 mt-0.5 md:mt-1">{stat.value}</p>
                    {stat.subtitle && (
                      <p className="text-xs md:text-sm text-gray-700 mt-1 md:mt-2 font-medium">{stat.subtitle}</p>
                    )}
                  </div>
                </Link>
              ))}
            </div>

            <Link href="/admin/payments" className="block bg-white rounded-lg shadow p-4 md:p-6 hover:shadow-md">
              <h2 className="font-bold text-gray-900">Payments</h2>
              <p className="text-sm text-gray-600">By payment creation date (UTC), including today. Net is gross less recorded refunds on those payments, before fees.</p>
              {!insights.payments.length && <p className="mt-3">No settled payments</p>}
              {insights.payments.map(({ currency, allTime, recent }) => (
                <div key={currency} className="mt-4 grid gap-4 sm:grid-cols-2">
                  {[{ label: 'All time', amounts: allTime }, { label: 'Last 30 UTC dates', amounts: recent }].map(({ label, amounts }) => (
                    <div key={label} className="min-w-0 break-words">
                      <h3 className="text-sm font-medium text-gray-700">{label} ({currency})</h3>
                      <p className="text-xl font-bold text-gray-900">Net {formatPayment(amounts.net, currency)}</p>
                      <p className="text-sm text-gray-700">Gross {formatPayment(amounts.gross, currency)} · Refunds {formatPayment(amounts.refunds, currency)}</p>
                    </div>
                  ))}
                </div>
              ))}
            </Link>

            <AdminInsights insights={insights} />

            {/* Recent Activity Section */}
            <div className="bg-white rounded-lg shadow">
              <div className="p-4 md:p-6 border-b border-gray-200">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 md:gap-3">
                    <Activity className="w-4 h-4 md:w-5 md:h-5 text-gray-700" />
                    <div>
                      <h2 className="text-base md:text-xl font-bold text-gray-900">Recent Activity</h2>
                      <p className="text-xs md:text-sm text-gray-600 mt-0.5 md:mt-1 hidden sm:block">Platform activity with detailed context</p>
                    </div>
                  </div>
                </div>
              </div>
              
              <div className="divide-y divide-gray-200">
                {sortedActivities.length === 0 ? (
                  <div className="p-6 md:p-8 text-center text-gray-500">
                    No recent activity to display
                  </div>
                ) : (
                  <>
                    {visibleActivities.map((activity) => {
                      const Icon = activity.icon;
                      return (
                        <div key={activity.id} className="px-3 py-2.5 md:p-4 hover:bg-gray-50 transition-colors">
                          <div className="flex items-start justify-between gap-2 md:gap-4">
                            <div className="flex items-start gap-2 md:gap-3 flex-1 min-w-0">
                              <div className={`p-1.5 md:p-2 rounded-lg ${activity.bgColor} flex-shrink-0`}>
                                <Icon className={`w-3.5 h-3.5 md:w-4 md:h-4 ${activity.color}`} />
                              </div>
                              
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 md:gap-2 flex-wrap">
                                  <span className="text-sm md:text-base font-medium text-gray-900">
                                    {activity.href ? <Link className="hover:underline" href={activity.href}>{activity.title}</Link> : activity.title}
                                  </span>
                                  {activity.metadata && (
                                    <span className="text-[10px] md:text-xs px-1.5 md:px-2 py-0.5 md:py-1 rounded-full font-medium bg-gray-100 text-gray-800">
                                      {activity.metadata}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs md:text-sm text-gray-600 mt-0.5 md:mt-1 line-clamp-2">{activity.description}</p>
                              </div>
                            </div>
                            
                            <time className="text-[10px] md:text-xs text-gray-500 whitespace-nowrap flex-shrink-0 mt-0.5">
                              {getRelativeTime(activity.timestamp)}
                            </time>
                          </div>
                        </div>
                      );
                    })}
                    
                    {/* Show More Button */}
                    {hasMoreItems && (
                      <div className="p-3 md:p-4 border-t border-gray-200 bg-gray-50">
                        <Button
                          onClick={handleShowMore}
                          variant="outline"
                          className="w-full flex items-center justify-center gap-2 hover:bg-white transition-colors text-sm"
                        >
                          <span>Show More</span>
                          <ChevronDown className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* Sticky Notes Modal */}
      <AdminStickyNotes
        isOpen={isStickyNotesOpen}
        onClose={() => setIsStickyNotesOpen(false)}
      />
    </>
  );
}
