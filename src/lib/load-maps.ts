let pending: Promise<void> | undefined;

/** Shared by search, maps and address editors. Retry after a network failure. */
export function loadMaps(): Promise<void> {
  if (process.env.NEXT_PUBLIC_REVIEW_BUILD === '1') return Promise.reject(new Error('Review map uses alternate tiles'));
  if (window.google?.maps?.places) return Promise.resolve();
  if (pending) return pending;
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!key) return Promise.reject(new Error('Maps unavailable'));
  pending = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&libraries=places`;
    script.async = true;
    const fail = () => {
      script.remove();
      pending = undefined;
      reject(new Error('Maps load failed'));
    };
    script.onload = () => window.google?.maps?.places ? resolve() : fail();
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return pending;
}
