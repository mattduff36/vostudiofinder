'use client';
import { logger } from '@/lib/logger';

import { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { Button } from '@/components/ui/Button';

import { EnhancedLocationFilter } from './EnhancedLocationFilter';
import { RadiusSlider } from './RadiusSlider';
import { useUserLocation } from '@/lib/location';
import { studio_type } from '@/types/prisma';

interface SearchFiltersProps {
  initialFilters: {
    location: string;
    studio_studio_types: string[];
    studio_services: string[];
    sortBy: string;
    sort_order: string;
    radius: number;
    lat?: number;
    lng?: number;
  };
  onSearch: (filters: Record<string, any>) => void;
  onFilterByMapArea?: () => void;
  isFilteringByMapArea?: boolean;
  visibleMarkerCount?: number;
  filterByMapAreaMaxMarkers?: number;
  isMapReady?: boolean;
  onApplyFilter?: () => void; // Optional callback for when Apply Filter is clicked (e.g., to close mobile modal)
  isMobileModalOpen?: boolean; // Track if mobile filter modal is open
  studioTypeCounts?: Record<string, number>; // Count of studios for each type in the current search area
}

export interface SearchFiltersRef {
  applyFilters: () => void;
}

export const SearchFilters = forwardRef<SearchFiltersRef, SearchFiltersProps>(function SearchFilters({ initialFilters, onSearch, onFilterByMapArea, isFilteringByMapArea, visibleMarkerCount, filterByMapAreaMaxMarkers = 30, isMapReady = true, onApplyFilter, isMobileModalOpen, studioTypeCounts = {} }, ref) {
  // Shared location for distance-sorting autocomplete suggestions
  const { userLocation, requestPreciseLocation } = useUserLocation();

  // Normalize filters for comparison (stable, comparable shape)
  const normalizeFilters = (f: typeof initialFilters) => ({
    location: (f.location || '').trim(),
    studio_studio_types: [...(f.studio_studio_types || [])].sort(),
    studio_services: [...(f.studio_services || [])].sort(),
    radius: f.radius || 10,
    sortBy: f.sortBy || 'name',
    sort_order: f.sort_order || 'asc',
    lat: f.lat,
    lng: f.lng,
  });

  // Studio types are unchecked by default - users must select what they want
  const filtersWithDefaults = {
    ...initialFilters,
    studio_studio_types: initialFilters.studio_studio_types || []
  };
  
  const [filters, setFilters] = useState(filtersWithDefaults);
  const [showActionButtons, setShowActionButtons] = useState(false);
  const radiusDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const lastAppliedRef = useRef(normalizeFilters(filtersWithDefaults));
  
  // Derive hasPendingChanges from real comparison
  const hasPendingChanges = JSON.stringify(normalizeFilters(filters)) !== JSON.stringify(lastAppliedRef.current);

  // Expose applyFilters method to parent component via ref
  // Used when mobile drawer closes (backdrop/scroll/Escape)
  useImperativeHandle(ref, () => ({
    applyFilters: () => {
      logger.log('🔍 Imperative applyFilters called (mobile drawer close)');
      const isDirty = JSON.stringify(normalizeFilters(filters)) !== JSON.stringify(lastAppliedRef.current);
      
      if (isDirty) {
        logger.log('✅ Filters changed since last search - triggering search');
        lastAppliedRef.current = normalizeFilters(filters);
        onSearch(filters);
      } else {
        logger.log('ℹ️ No changes since last search - just closing drawer');
      }
      
      // Always hide buttons (drawer is closing)
      setShowActionButtons(false);
    }
  }), [filters, onSearch]); // normalizeFilters is stable, doesn't need to be in deps

  useEffect(() => {
    if (radiusDebounceRef.current) clearTimeout(radiusDebounceRef.current);
    logger.log('Updating filters with initialFilters:', initialFilters);
    // Studio types are unchecked by default - users must select what they want
    const updatedFilters = {
      ...initialFilters,
      studio_studio_types: initialFilters.studio_studio_types || []
    };
    setFilters(updatedFilters);
    // Update last applied filters (this represents the current search state from URL)
    lastAppliedRef.current = normalizeFilters(updatedFilters);
    setShowActionButtons(false);
  }, [initialFilters]); // normalizeFilters is stable, doesn't need to be in deps

  // Cleanup timeouts on unmount
  useEffect(() => {
    return () => {
      if (radiusDebounceRef.current) {
        clearTimeout(radiusDebounceRef.current);
      }
    };
  }, []);

  const handleFilterChange = (key: string, value: any) => {
    logger.log(`HandleFilterChange called - key: ${key}, value: ${value}`);
    logger.log('Current filters state:', filters);
    
    const newFilters = { ...filters, [key]: value };
    
    // Always preserve coordinates if they exist (except when explicitly changing location without coordinates)
    if (filters.lat && filters.lng) {
      newFilters.lat = filters.lat;
      newFilters.lng = filters.lng;
      logger.log('Preserving coordinates:', { lat: filters.lat, lng: filters.lng });
    } else {
      logger.log('No coordinates to preserve - filters.lat:', filters.lat, 'filters.lng:', filters.lng);
    }
    
    logger.log('Final newFilters being sent to onSearch:', newFilters);
    
    setFilters(newFilters);
    
    // RULE: Only trigger search if there's a location (except for location changes themselves)
    if (key === 'location' || (newFilters.location && newFilters.location.trim() !== '')) {
      logger.log('✅ Triggering search - location exists or location is being changed');
      onSearch(newFilters);
    } else {
      logger.log('🚫 Skipping search - no location provided');
    }
  };

  // Disabled for now - not currently used in the UI
  // const handleServiceToggle = (service: string) => {
  //   const currentServices = filters.studio_services || [];
  //   const updatedServices = currentServices.includes(service)
  //     ? currentServices.filter(s => s !== service)
  //     : [...currentServices, service];
  //   
  //   const newFilters = { ...filters, studio_services: updatedServices };
  //   
  //   // Preserve coordinates if they exist
  //   if (filters.lat && filters.lng) {
  //     newFilters.lat = filters.lat;
  //     newFilters.lng = filters.lng;
  //   }
  //   
  //   setFilters(newFilters);
  //   
  //   // RULE: Only trigger search if there's a location
  //   if (newFilters.location && newFilters.location.trim() !== '') {
  //     logger.log('✅ Service toggle triggering search - location exists');
  //     onSearch(newFilters);
  //   } else {
  //     logger.log('🚫 Service toggle skipping search - no location provided');
  //   }
  // };



  const clearFilters = () => {
    if (radiusDebounceRef.current) clearTimeout(radiusDebounceRef.current);
    const clearedFilters = {
      location: '',
      studio_studio_types: [],
      studio_services: [],
      sortBy: 'name',
      sort_order: 'asc',
      radius: 10, // Default radius is 10 miles
      // Clear coordinates to remove the radius circle from the map - omit lat/lng properties
    };
    lastAppliedRef.current = normalizeFilters(clearedFilters);
    setFilters(clearedFilters);
    onSearch(clearedFilters);
  };

  const studioTypeOptions = [
    { value: studio_type.HOME, label: 'Home', fullLabel: 'Home Studio' },
    { value: studio_type.RECORDING, label: 'Recording', fullLabel: 'Recording Studio' },
    { value: studio_type.PODCAST, label: 'Podcast', fullLabel: 'Podcast Studio' },
    { value: studio_type.VOICEOVER, label: 'Voiceover', fullLabel: 'Voiceover Artist' },
    { value: studio_type.AUDIO_PRODUCER, label: 'Audio Producer', fullLabel: 'Audio Producer' },
    { value: studio_type.VO_COACH, label: 'Voiceover Coach', fullLabel: 'Voiceover Coach' },
  ];

  // Disabled for now - not currently used in the UI
  // const serviceOptions = [
  //   { value: ServiceType.SOURCE_CONNECT, label: 'Source Connect' },
  //   { value: ServiceType.SOURCE_CONNECT_NOW, label: 'Source Connect Nexus' },
  //   { value: ServiceType.CLEANFEED, label: 'Cleanfeed' },
  //   { value: ServiceType.SESSION_LINK_PRO, label: 'Session Link Pro' },
  //   { value: ServiceType.ZOOM, label: 'Zoom' },
  //   { value: ServiceType.TEAMS, label: 'Microsoft Teams' },
  // ];

  const hasActiveFilters = filters.location || filters.studio_studio_types.length > 0 || filters.studio_services.length > 0 || filters.radius !== 10;

  const handleStudioTypeToggle = (studio_type: string) => {
    if (radiusDebounceRef.current) clearTimeout(radiusDebounceRef.current);
    const currentTypes = filters.studio_studio_types || [];
    const updatedTypes = currentTypes.includes(studio_type)
      ? currentTypes.filter(type => type !== studio_type)
      : [...currentTypes, studio_type];
    
    const newFilters = { ...filters, studio_studio_types: updatedTypes };
    
    // Preserve coordinates if they exist
    if (filters.lat && filters.lng) {
      newFilters.lat = filters.lat;
      newFilters.lng = filters.lng;
    }
    
    setFilters(newFilters);
    
    setShowActionButtons(true);
  };

  return (
    <div 
      className="bg-white rounded-lg border border-gray-200 shadow-lg px-4 lg:px-6 py-2 lg:py-3 space-y-4 lg:space-y-6 overflow-visible"
    >
      {/* Location */}
      <div>
        <h2 className="!mt-0 !mb-2 !text-base !font-semibold pr-16 lg:pr-0">Filter studios</h2>
        <div className="space-y-2">
          <EnhancedLocationFilter
            value={filters.location}
            userLocation={userLocation}
            onSearchFocus={requestPreciseLocation}
            onChange={(value, placeDetails) => {
              if (radiusDebounceRef.current) clearTimeout(radiusDebounceRef.current);
              // Update the location value in state
              const newFilters = { ...filters, location: value };
              
              // If this is a selection from the dropdown (placeDetails exists), 
              // extract coordinates and add them to the filters
              if (placeDetails && placeDetails.geometry?.location) {
                const lat = typeof placeDetails.geometry.location.lat === 'function' 
                  ? placeDetails.geometry.location.lat() 
                  : placeDetails.geometry.location.lat;
                const lng = typeof placeDetails.geometry.location.lng === 'function' 
                  ? placeDetails.geometry.location.lng() 
                  : placeDetails.geometry.location.lng;
                
                newFilters.lat = lat;
                newFilters.lng = lng;
                
                logger.log('Location selected - coordinates extracted:', { lat, lng });
                logger.log('New filters with coordinates:', newFilters);
                
                // Set state but don't auto-search - user must click Apply Filter or press Enter
                setFilters(newFilters);
                setShowActionButtons(true);
              } else {
                logger.log('Just typing location, no coordinates - not searching yet');
                // Just typing, update state but don't search until Enter/button pressed
                setFilters(newFilters);
              }
            }}
            onEnterKey={(typedValue) => {
              if (radiusDebounceRef.current) clearTimeout(radiusDebounceRef.current);
              // Trigger search when Enter is pressed
              // typedValue is passed from the input component to avoid async state issues
              const newFilters = { ...filters };
              
              // If a typed value was passed, use it (user pressed Enter without selecting autocomplete)
              if (typedValue) {
                newFilters.location = typedValue;
                // Clear coordinates since this is a text-based search
                // Backend will use fallback coordinates or text search
                delete newFilters.lat;
                delete newFilters.lng;
                logger.log('Enter pressed with typed value:', typedValue);
              } else if (filters.lat && filters.lng) {
                // If we have coordinates from a previous autocomplete selection, keep them
                newFilters.lat = filters.lat;
                newFilters.lng = filters.lng;
                logger.log('Enter pressed with existing coordinates:', { lat: filters.lat, lng: filters.lng });
              }
              
              logger.log('Triggering search with filters:', newFilters);
              onSearch(newFilters);
            }}
            placeholder="Location or postcode"
          />
          
          <RadiusSlider
            radius={filters.radius}
            onChange={newRadius => {
              setFilters({ ...filters, radius: newRadius });
              if (radiusDebounceRef.current) clearTimeout(radiusDebounceRef.current);
              if (isMobileModalOpen) {
                setShowActionButtons(true);
                return;
              }
              radiusDebounceRef.current = setTimeout(() => handleFilterChange('radius', newRadius), 1000);
            }}
          />
          {!filters.location && <p className="text-xs text-gray-600">Choose a location to search by distance.</p>}
        </div>
      </div>

      {/* Studio Types / Services */}
      <fieldset className="min-w-0">
        <legend className="block text-sm font-medium text-black">Studio type or service</legend>
        <p className="text-xs text-gray-600 mb-2">Select one or more. Leave all unselected to see every type.</p>
        {/* Mobile: Compact toggle buttons with wrapping */}
        <div className="grid grid-cols-2 gap-2 lg:hidden">
          {studioTypeOptions.map(option => {
            const isSelected = filters.studio_studio_types.includes(option.value);
            const count = studioTypeCounts[option.value] || 0;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleStudioTypeToggle(option.value)}
                className={`min-h-11 px-2 py-2 rounded-lg border-2 transition-colors text-sm font-medium flex items-center justify-between ${
                  isSelected
                    ? 'border-brand-600 bg-brand-50 text-brand-700'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 active:bg-gray-50'
                }`}
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{option.label}</span>
                <span className="ml-1 text-xs font-semibold text-brand-600 bg-white px-1 py-0.5 rounded">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        {/* Desktop: Original checkbox style with result counts */}
        <div className="hidden lg:block space-y-2">
          {studioTypeOptions.map(option => {
            const count = studioTypeCounts[option.value] || 0;
            return (
              <label
                key={option.value}
                className="flex items-center justify-between cursor-pointer group"
              >
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    checked={filters.studio_studio_types.includes(option.value)}
                    onChange={() => handleStudioTypeToggle(option.value)}
                    className="rounded"
                  />
                  <span className="text-sm text-black">{option.fullLabel}</span>
                </div>
                <span className="text-sm text-gray-500 font-medium">{count}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {/* Filter by Map Area - Always show on desktop but disable when unusable */}
      {onFilterByMapArea && (
        <div className="hidden lg:block">
          {(() => {
            const isOverLimit = (visibleMarkerCount ?? 0) > filterByMapAreaMaxMarkers;
            const isDisabled = !isFilteringByMapArea && (!isMapReady || isOverLimit);
            
            let tooltipText = '';
            if (isDisabled) {
              if (!isMapReady) {
                tooltipText = 'Wait for the map to finish loading to enable.';
              } else if (isOverLimit) {
                tooltipText = `Refine your search to ${filterByMapAreaMaxMarkers} studios or less to enable.`;
              }
            }
            
            return (
              <div>
                <Button
                  onClick={onFilterByMapArea}
                  aria-pressed={!!isFilteringByMapArea}
                  variant={isFilteringByMapArea ? "primary" : "outline"}
                  className="w-full"
                  size="sm"
                  disabled={isDisabled}
                >
                  {isFilteringByMapArea ? 'Clear map area filter' : 'Filter by Map Area'}
                </Button>
                {tooltipText && <p className="mt-2 text-xs text-gray-600">{tooltipText}</p>}
              </div>
            );
          })()}
          {isFilteringByMapArea && (
            <p className="text-xs text-gray-500 mt-2 text-center">
              Showing {visibleMarkerCount || 0} studios visible on map
            </p>
          )}
        </div>
      )}

      {/* Pending changes */}
      {showActionButtons && hasPendingChanges && (
        <>
          {/* Subtle divider */}
          <div className="border-t border-gray-200 my-4" />
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                if (radiusDebounceRef.current) clearTimeout(radiusDebounceRef.current);
                logger.log('✅ Apply Filter clicked - always triggering search');
                // Always trigger search (even with no location - global filtered results)
                lastAppliedRef.current = normalizeFilters(filters);
                setShowActionButtons(false);
                onSearch(filters);
                // Call optional callback (e.g., to close mobile modal)
                if (onApplyFilter) {
                  onApplyFilter();
                }
              }}
              variant="primary"
              className="flex-1 min-h-11 min-w-24"
              size="sm"
            >
              Apply filters
            </Button>
            <Button
              onClick={clearFilters}
              variant="outline"
              className="flex-1 min-h-11 min-w-24"
              size="sm"
            >
              Clear filters
            </Button>
          </div>
        </>
      )}

      {(!hasPendingChanges || !showActionButtons) && hasActiveFilters && (
        <>
          {/* Subtle divider */}
          <div className="border-t border-gray-200 my-4" />
          <Button
            onClick={clearFilters}
            variant="outline"
            className="w-full"
            size="sm"
          >
            Clear filters
          </Button>
        </>
      )}

    </div>
  );
});
