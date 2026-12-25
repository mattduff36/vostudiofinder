'use client';

import { useState, useEffect } from 'react';
import { Analytics } from '@vercel/analytics/react';
import Script from 'next/script';

export function useAnalyticsConsent() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const check = () => setAllowed(document.cookie.split(';').some(c => c.trim() === 'vsf_cookie_consent=all'));
    check();
    window.addEventListener('vsf:consent', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    return () => {
      window.removeEventListener('vsf:consent', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, []);
  return allowed;
}

export function DynamicAnalytics() {
  const allowed = useAnalyticsConsent();
  if (!allowed || process.env.NEXT_PUBLIC_REVIEW_BUILD === '1') return null;
  return <>
    <Analytics />
    <Script src="https://www.googletagmanager.com/gtag/js?id=G-JKPCYM50W7" />
    <Script id="vsf-consented-ga">{`
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', 'G-JKPCYM50W7', {page_location: location.origin + location.pathname, page_referrer: ''});
    `}</Script>
  </>;
}
