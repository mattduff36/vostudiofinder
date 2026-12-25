'use client';

import dynamic from 'next/dynamic';
const ReviewMap = dynamic(() => import('./ReviewMap'), { ssr: false });
import { loadMaps } from '@/lib/load-maps';
import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { isCompleteAddress } from '@/lib/utils/address';

interface SimpleStudioMapProps {
  latitude?: number | undefined;
  longitude?: number | undefined;
  address: string;
  fullAddress?: string;
  useCoordinates?: boolean; // Force using coordinates instead of address
  showExactLocation?: boolean; // Show exact pin or approximate area
  height?: string;
  className?: string;
}

export function SimpleStudioMap(props: SimpleStudioMapProps) {
  if (process.env.NEXT_PUBLIC_REVIEW_BUILD === '1' && props.latitude != null && props.longitude != null) {
    const position = { lat: props.latitude, lng: props.longitude };
    const area = props.showExactLocation === false;
    return <ReviewMap center={position} area={area} zoom={area ? 12 : 14} height={props.height ?? '300px'}
      className={props.className ?? ''} markers={area ? [] : [{ id: 'studio', title: props.address, position }]} />;
  }
  return <StudioMapCanvas {...props} />;
}

function StudioMapCanvas({
  latitude,
  longitude,
  address,
  fullAddress,
  useCoordinates = false,
  showExactLocation = true,
  height = '300px',
  className = '',
}: SimpleStudioMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const geocoderRef = useRef<any>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [geocodedLocation, setGeocodedLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);

  // Load Google Maps script
  useEffect(() => {
    let active = true;
    loadMaps().then(() => { if (active) setIsLoaded(true); })
      .catch(() => { if (active) setHasError(true); });
    return () => { active = false; };
  }, []);

  // Determine whether to use address or coordinates
  // IMPORTANT: When privacy mode is enabled (showExactLocation = false),
  // use the public area centre supplied by the server. Do not geocode a street address.
  const addressToUse = fullAddress || address;
  const shouldUseAddress = !useCoordinates && 
                          showExactLocation && // Only geocode address when showing exact location
                          addressToUse && 
                          isCompleteAddress(addressToUse);

  // Geocode address if we should use it and haven't geocoded yet
  useEffect(() => {
    if (!isLoaded || !shouldUseAddress || geocodedLocation || isGeocoding || !addressToUse) return;

    const googleMaps = window.google.maps as any;
    
    if (!geocoderRef.current) {
      geocoderRef.current = new googleMaps.Geocoder();
    }

    setIsGeocoding(true);
    geocoderRef.current.geocode(
      { address: addressToUse },
      (results: any[], status: string) => {
        setIsGeocoding(false);
        if (status === 'OK' && results && results.length > 0) {
          const location = results[0].geometry.location;
          setGeocodedLocation({
            lat: location.lat(),
            lng: location.lng(),
          });
        } else {
          // If geocoding fails, fall back to coordinates
          console.warn('Geocoding failed, falling back to coordinates');
        }
      }
    );
  }, [isLoaded, shouldUseAddress, addressToUse, geocodedLocation, isGeocoding]);

  // Initialize map
  useEffect(() => {
    if (!isLoaded || !mapRef.current) return;

    // Determine final location to use
    let finalLat: number | null = null;
    let finalLng: number | null = null;
    const hasCoords = latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined;

    if (useCoordinates && hasCoords) {
      // Force using coordinates
      finalLat = latitude;
      finalLng = longitude;
    } else if (shouldUseAddress && geocodedLocation) {
      // Use geocoded address location
      finalLat = geocodedLocation.lat;
      finalLng = geocodedLocation.lng;
    } else if (hasCoords) {
      // Fall back to provided coordinates
      finalLat = latitude;
      finalLng = longitude;
    } else {
      // No location available yet - wait for geocoding or coordinates
      if (shouldUseAddress && !geocodedLocation && !isGeocoding) {
        // Still waiting for geocoding, don't render yet
        return;
      }
      // No location available
      return;
    }

    if (finalLat === null || finalLng === null) return;

    // Clear existing map instance if it exists
    if (mapInstanceRef.current) {
      mapInstanceRef.current = null;
    }

    const googleMaps = window.google.maps as any;
    const map = new googleMaps.Map(mapRef.current, {
      center: { lat: finalLat, lng: finalLng },
      zoom: 9, // Shows wider area around postcode/coordinates for privacy
      minZoom: 2, // Prevent zooming out too far
      maxZoom: 12, // Limit zoom for privacy - prevent zooming in too close (1 step closer than before)
      zoomControl: true,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false, // Disabled - using custom fullscreen button on mobile
      gestureHandling: 'cooperative', // Require two-finger scroll on mobile, Ctrl+scroll on desktop
      styles: [
        {
          featureType: 'poi',
          elementType: 'labels',
          stylers: [{ visibility: 'off' }],
        },
      ],
    });

    // Add marker or circle based on privacy setting
    if (showExactLocation) {
      // Show exact pin location (default Google Maps pin)
      new googleMaps.Marker({
        position: { lat: finalLat, lng: finalLng },
        map: map,
        // No title to protect privacy
      });
    } else {
      // The server supplies an area centre, never the saved exact pin.
      new googleMaps.Circle({
        center: { lat: finalLat, lng: finalLng },
        radius: 300,
        strokeColor: '#9C060B',
        strokeOpacity: 0.8,
        strokeWeight: 2,
        fillColor: '#9C060B',
        fillOpacity: 0.16,
        clickable: false,
        map,
      });
    }

    mapInstanceRef.current = map;
  }, [isLoaded, useCoordinates, shouldUseAddress, geocodedLocation, isGeocoding, latitude, longitude, addressToUse, address, showExactLocation]);

  // Check if we have a valid location
  const hasCoords = latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined;
  const hasValidLocation = useCoordinates
    ? hasCoords
    : (shouldUseAddress && geocodedLocation) || hasCoords;

  if (hasError || !hasValidLocation) {
    return (
      <div 
        className={`bg-gray-100 rounded-lg flex items-center justify-center ${className}`}
        style={{ height }}
      >
        <div className="text-center text-gray-500">
          <MapPin className="w-8 h-8 mx-auto mb-2" />
          <p className="text-sm">Map unavailable</p>
          <p className="text-xs text-gray-400">{address}</p>
        </div>
      </div>
    );
  }

  return (
    <div 
      ref={mapRef} 
      className={`rounded-lg ${className}`}
      style={{ height }}
    />
  );
}

