'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { useAnalyticsConsent } from '@/components/consent/DynamicAnalytics';

export function PageViewTracker() {
  const allowed = useAnalyticsConsent();
  const pathname = usePathname();
  const lastTracked = useRef('');

  useEffect(() => {
    if (!allowed) {
      lastTracked.current = '';
      return;
    }
    if (pathname === lastTracked.current || /^\/(admin|auth|dashboard|private)(\/|$)/.test(pathname)) return;

    const timeout = setTimeout(() => {
      lastTracked.current = pathname;
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: pathname,
          referrer: document.referrer ? new URL(document.referrer).origin : null,
        }),
        keepalive: true,
      }).catch(() => {
        // Silently ignore tracking failures
      });
    }, 100);

    return () => clearTimeout(timeout);
  }, [pathname, allowed]);

  return null;
}
