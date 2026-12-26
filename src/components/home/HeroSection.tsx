'use client';
import { logger } from '@/lib/logger';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { colors } from '@/lib/theme';
import { EnhancedSearchBar } from '../search/EnhancedSearchBar';
import styles from './HeroSection.module.css';
import Image from 'next/image';

export function HeroSection() {
  logger.log('🏠 HeroSection component rendered');
  const router = useRouter();
  const [heroHeight, setHeroHeight] = useState<number | null>(null);
  const lastWidthRef = useRef<number | null>(null);
  const hasInitializedRef = useRef(false);

  // Lock hero height on mount and only update on width changes (rotation)
  useEffect(() => {
    const updateHeight = () => {
      const currentWidth = window.innerWidth;
      const currentHeight = window.innerHeight;
      
      // Only update if:
      // 1. Initial mount (not yet initialized)
      // 2. Width changed (rotation/resize), but NOT just height change (browser UI)
      if (!hasInitializedRef.current || (lastWidthRef.current !== null && currentWidth !== lastWidthRef.current)) {
        setHeroHeight(currentHeight);
        lastWidthRef.current = currentWidth;
        hasInitializedRef.current = true;
        logger.log('🏠 Hero height locked:', currentHeight, 'width:', currentWidth);
      }
    };

    updateHeight();
    
    // Listen for resize events
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearch = (location: string, coordinates?: { lat: number; lng: number }, radius?: number) => {
    logger.log('Location search initiated:', { location, coordinates, radius });
    
    // Build URL parameters for studios page
    const params = new URLSearchParams();
    
    // Set location parameter
    params.set('location', location);
    
    // Set coordinates if available
    if (coordinates) {
      params.set('lat', coordinates.lat.toString());
      params.set('lng', coordinates.lng.toString());
    }
    
    // Set radius if provided
    if (radius) {
      params.set('radius', radius.toString());
    }
    
    // Navigate to studios page with parameters
    router.push(`/studios?${params.toString()}`);
  };

  return (
    <div className="relative text-white overflow-visible min-h-screen flex flex-col w-full max-w-full motion-safe:transition-[padding-top] motion-safe:duration-200" style={{ minHeight: heroHeight ? `${heroHeight}px` : '100dvh', paddingTop: 'var(--dropdown-offset, 0px)' }}>
        {/* Background Image */}
        <div className="absolute inset-0 overflow-hidden">
          <Image
            src="/bottom-banner.webp"
            alt=""
            fill
            className="object-cover"
            priority
          />
          <div className="absolute inset-0 bg-black/60" />
        </div>

      {/* Hero Content */}
      <div className="relative z-10 pt-24 pb-20 md:pt-28 md:pb-12 w-full my-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <h1 className={`hp1 ${styles.title} text-center text-balance`} style={{ color: colors.background }}>
            Find a<br className="hidden sm:block"/>
            <span className="sm:hidden"> </span>
            <span className="font-semibold">Voiceover Recording Studio</span>
          </h1>

          <h2 className={`hp2 ${styles.subtitle} text-center text-balance`} style={{ color: colors.background }}>
            Professional Voiceover, Podcast & Recording Studios Worldwide
          </h2>

          <p className="hp3 !mt-4 !pb-0 text-center font-semibold leading-relaxed">
            <span className="sr-only">Got a studio? List it FREE!</span>
            <span aria-hidden="true" className="box-decoration-clone rounded bg-brand-600 px-2 py-1">
              {'Got a studio? List it FREE!'.split('').map((char, i) => (
                char === ' ' ? char : (
                  <span key={i} className={styles.letter} style={{ animationDelay: `${1 + i * 0.05 + (i >= 14 ? 0.8 : 0)}s` }}>
                    {char}
                  </span>
                )
              ))}
            </span>
          </p>

          {/* Enhanced Search Form */}
          <div className="max-w-4xl mx-auto mt-6 sm:mt-8 md:mt-10 sm:px-4 w-full">
            <EnhancedSearchBar
              placeholder="Studio Search..."
              showRadius={true}
              onSearch={handleSearch}
            />
          </div>

        </div>
      </div>
    </div>
  );
}
