'use client';

import React, { useState, useEffect } from 'react';


type ConsentLevel = 'all' | 'necessary' | 'decline' | null;

// Extend Window interface for Google Analytics
declare global {
  interface Window {
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
  }
}

interface CookieConsentBannerProps {
  initialLevel: ConsentLevel;
}

export function CookieConsentBanner({ initialLevel }: CookieConsentBannerProps) {
  const [showBanner, setShowBanner] = useState(initialLevel === null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAnimatingOut, setIsAnimatingOut] = useState(false);
  const animationTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const errorOccurredRef = React.useRef<boolean>(false);

  useEffect(() => {
    const open = () => setShowBanner(true);
    window.addEventListener('vsf:preferences', open);
    return () => window.removeEventListener('vsf:preferences', open);
  }, []);

  // Manage body class for conditional mobile padding
  // Keep class active during both visible state AND exit animation
  useEffect(() => {
    if (showBanner || isAnimatingOut) {
      document.body.classList.add('cookie-banner-visible');
    } else {
      document.body.classList.remove('cookie-banner-visible');
    }
    
    return () => {
      document.body.classList.remove('cookie-banner-visible');
    };
  }, [showBanner, isAnimatingOut]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (animationTimeoutRef.current) {
        clearTimeout(animationTimeoutRef.current);
      }
    };
  }, []);

  // Don't render if user has already made a choice and animation is complete
  if (!showBanner && !isAnimatingOut) {
    return null;
  }

  const handleConsent = async (level: 'all' | 'necessary' | 'decline') => {
    setIsSubmitting(true);

    try {
      // Delete existing Google Analytics cookies if user declines or chooses necessary only
      if (level === 'decline' || level === 'necessary') {
        // Get all cookies
        const cookies = document.cookie.split(';');
        
        // Delete GA cookies
        cookies.forEach(cookie => {
          const cookieName = cookie.split('=')[0]?.trim();
          if (cookieName && (cookieName.startsWith('_ga') || cookieName.startsWith('_gid') || cookieName.startsWith('_gat'))) {
            // Delete cookie by setting it to expire
            document.cookie = `${cookieName}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;`;
          }
        });
      }

      // Send consent choice to server
      const response = await fetch('/api/consent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ level }),
      });

      if (response.ok) {
        window.dispatchEvent(new Event('vsf:consent'));
        if (level !== 'all' && initialLevel === 'all') {
          window.location.reload();
          return;
        }
        if (level !== 'all' && window.gtag) {
          window.location.reload();
          return;
        }
        // Hide banner with smooth animation
        setIsAnimatingOut(true);
        // Don't reset isSubmitting yet - wait for animation to complete
        // This prevents race condition where buttons become enabled while banner is still animating
        // Reset error flag before setting timeout
        errorOccurredRef.current = false;
        // Clear any existing timeout
        if (animationTimeoutRef.current) {
          clearTimeout(animationTimeoutRef.current);
        }
        animationTimeoutRef.current = setTimeout(() => {
          // Only apply timeout state changes if no error occurred
          // This prevents race condition where error occurs after timeout is set
          if (!errorOccurredRef.current) {
            setShowBanner(false);
            setIsAnimatingOut(false);
            // Reset submitting state after animation completes
            setIsSubmitting(false);
          }
          animationTimeoutRef.current = null;
        }, 300); // Match transition duration
      } else {
        console.error('Failed to set cookie consent');
        // Mark error occurred to prevent timeout callback from overwriting error state
        errorOccurredRef.current = true;
        // Clear any pending animation timeout
        if (animationTimeoutRef.current) {
          clearTimeout(animationTimeoutRef.current);
          animationTimeoutRef.current = null;
        }
        // Reset all states immediately on error
        setIsAnimatingOut(false);
        setIsSubmitting(false);
        // Unconditionally restore banner visibility on error
        // Don't check showBanner state as it may be stale due to closure
        setShowBanner(true);
      }
    } catch (error) {
      console.error('Error setting cookie consent:', error);
      // Mark error occurred to prevent timeout callback from overwriting error state
      errorOccurredRef.current = true;
      // Clear any pending animation timeout
      if (animationTimeoutRef.current) {
        clearTimeout(animationTimeoutRef.current);
        animationTimeoutRef.current = null;
      }
      // Reset all states immediately on error
      setIsAnimatingOut(false);
      setIsSubmitting(false);
      // Unconditionally restore banner visibility on error
      // Don't check showBanner state as it may be stale due to closure
      setShowBanner(true);
    }
  };

  return (
    <div className={`fixed bottom-0 left-0 right-0 z-[9999] bg-black/95 backdrop-blur-sm border-t border-white/10 transition-all duration-300 ease-in-out ${
      showBanner && !isAnimatingOut ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-full pointer-events-none'
    }`}>
      <section aria-label="Cookie preferences" className="max-w-7xl mx-auto p-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
        <p className="text-sm text-white/90 flex-1">
          We use essential cookies to run the site. Can we also measure visits to improve it?{' '}
          <a href="/privacy" className="underline underline-offset-2 hover:text-white">Privacy policy</a>
        </p>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => handleConsent('necessary')} disabled={isSubmitting}
            className="min-h-11 px-3 rounded-lg text-sm font-medium bg-zinc-700 text-white hover:bg-zinc-600 disabled:opacity-60">
            Necessary Only
          </button>
          <button type="button" onClick={() => handleConsent('all')} disabled={isSubmitting}
            className="min-h-11 px-3 rounded-lg text-sm font-medium bg-red-700 text-white hover:bg-red-800 disabled:opacity-60">
            Accept All
          </button>
        </div>
      </section>
    </div>
  );
}
