'use client';
import { loadMaps } from '@/lib/load-maps';
import { logger } from '@/lib/logger';

import { useEffect, useRef, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { colors } from '@/components/home/HomePage';

interface LocationAutocompleteProps {
  value: string;
  onChange: (value: string, placeDetails?: any) => void;
  onEnterKey?: () => void;
  onSearch?: () => void;
  placeholder?: string;
  className?: string;
}

export function LocationAutocomplete({
  value,
  onChange,
  onEnterKey,
  onSearch,
  placeholder = "Search...",
  className = ""
}: LocationAutocompleteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const autocompleteRef = useRef<any>(null);
  const onChangeRef = useRef(onChange);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isAutocompleteSelection, setIsAutocompleteSelection] = useState(false);

  // Keep the onChange ref up to date
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Load Google Maps script with Places library
  useEffect(() => {
    let active = true;
    loadMaps().then(() => { if (active) setIsLoaded(true); })
      .catch(() => { if (active) console.warn('Map unavailable'); });
    return () => { active = false; };
  }, []);

  // Initialize autocomplete
  useEffect(() => {
    if (!isLoaded || !inputRef.current || autocompleteRef.current) {
      logger.log('🚫 Autocomplete init skipped:', { isLoaded, hasInput: !!inputRef.current, hasAutocomplete: !!autocompleteRef.current });
      return;
    }

    logger.log('🎯 Initializing Google Places Autocomplete...');
    
    const autocomplete = new window.google.maps.places.Autocomplete(inputRef.current, {
      types: ['(cities)'], // Restrict to cities, regions, and countries
      fields: ['place_id', 'formatted_address', 'name', 'geometry', 'address_components'],
      componentRestrictions: { country: ['us', 'gb', 'ca', 'au', 'ie', 'nz'] }, // Multiple countries, no bias
    });

    autocompleteRef.current = autocomplete;
    logger.log('✅ Autocomplete initialized successfully');

    // Listen for place selection
    autocomplete.addListener('place_changed', () => {
      const place = autocomplete.getPlace();
      
      if (place && place.formatted_address) {
        logger.log('🎯 Autocomplete place selected:', place.formatted_address, 'with geometry:', !!place.geometry);
        setIsAutocompleteSelection(true);
        onChangeRef.current(place.formatted_address, place);
        
        // Reset flag after a brief delay to allow input onChange to be skipped
        setTimeout(() => {
          setIsAutocompleteSelection(false);
        }, 100);
      }
    });

    return () => {
      if (autocompleteRef.current) {
        window.google.maps.event.clearInstanceListeners(autocompleteRef.current);
        autocompleteRef.current = null;
      }
    };
  }, [isLoaded]); // Remove onChange from dependencies to prevent re-initialization

  // Handle manual input changes
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Skip manual typing changes if autocomplete selection just happened
    if (isAutocompleteSelection) {
      logger.log('🚫 Skipping manual input change during autocomplete selection');
      return;
    }
    
    logger.log('✍️ Manual typing detected:', e.target.value);
    onChange(e.target.value);
  };

  // Handle Enter key press
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onEnterKey) {
      e.preventDefault();
      onEnterKey();
    }
  };

  return (
    <div className="relative">
      <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
      <input
        ref={inputRef}
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        className={`w-full pl-10 ${onSearch ? 'pr-14' : 'pr-4'} py-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent ${className}`}
      />
      {onSearch && (
        <button
          type="button"
          onClick={onSearch}
          className="absolute right-2 top-1/2 transform -translate-y-1/2 text-white rounded-md p-1.5 transition-colors"
          style={{ 
            backgroundColor: colors.primary,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = colors.primaryHover;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = colors.primary;
          }}
          aria-label="Search"
        >
          <Search className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
