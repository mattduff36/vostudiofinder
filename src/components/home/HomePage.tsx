'use client';

import { Session } from 'next-auth';
import { colors } from '@/lib/theme';
import { HeroSection } from './HeroSection';
import { FeaturedStudios } from './FeaturedStudios';
import { CombinedCTASection } from './CombinedCTASection';
import { NewCTASection } from './NewCTASection';
import { Footer } from './Footer';

export { colors };

interface HomePageProps {
  session: Session | null;
  featuredStudios: any[];
  stats: {
    totalStudios: number;
    totalUsers: number;
    totalCountries: number;
  };
}

export function HomePage({ session, featuredStudios, stats }: HomePageProps) {
  return (
    <div className="min-h-screen -mt-16 md:-mt-[72px] w-full max-w-full overflow-x-hidden flex flex-col" style={{ backgroundColor: colors.background }}>
      <div className="flex-1 motion-reduce:[&_*]:!transition-none motion-reduce:[&_*]:!animate-none">
        {/* Hero Section */}
        <HeroSection />
        
        {/* Featured Studios */}
        <FeaturedStudios studios={featuredStudios} session={session} />
        
        {/* Combined Stats and CTA Section */}
        <CombinedCTASection session={session} stats={stats} />
        
        {/* New CTA Section */}
        <NewCTASection />
      </div>
      
      {/* Footer - Desktop only */}
      <div className="hidden md:block">
        <Footer />
      </div>
    </div>
  );
}
