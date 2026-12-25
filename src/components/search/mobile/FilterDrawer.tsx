/**
 * FilterDrawer - Mobile Dropdown Box for Search Filters
 * 
 * Compact popup that appears from top-left, similar to MobileMenu style.
 * Contains SearchFilters component with mobile-optimized layout.
 * 
 * Only visible below the desktop breakpoint.
 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { zIndex } from '@/lib/theme';
import { SearchFilters, SearchFiltersRef } from '../SearchFilters';

interface FilterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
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
  onFilterByMapArea?: (() => void) | undefined;
  isFilteringByMapArea?: boolean | undefined;
  visibleMarkerCount?: number | undefined;
  filterByMapAreaMaxMarkers?: number;
  isMapReady?: boolean;
  studioTypeCounts?: Record<string, number>;
}

export function FilterDrawer({
  isOpen,
  onClose,
  initialFilters,
  onSearch,
  onFilterByMapArea,
  isFilteringByMapArea,
  visibleMarkerCount,
  filterByMapAreaMaxMarkers,
  isMapReady,
  studioTypeCounts = {},
}: FilterDrawerProps) {
  const filtersRef = useRef<SearchFiltersRef>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [drawerPosition, setDrawerPosition] = useState({ top: 249, left: 32 }); // Default fallback values

  // Calculate drawer position based on mobile controls element
  useEffect(() => {
    const calculatePosition = () => {
      // Find the mobile controls sticky bar
      const mobileControls = document.querySelector('[data-studio-controls]');
      
      if (mobileControls) {
        const rect = mobileControls.getBoundingClientRect();
        // A fixed panel needs viewport coordinates, including after scrolling.
        const top = Math.min(rect.bottom + 4, window.innerHeight * 0.45);
        const left = 16;
        
        setDrawerPosition({ top, left });
      }
    };

    // Calculate on mount and when drawer opens
    if (isOpen) {
      calculatePosition();
      
      // Recalculate on scroll and resize
      const handleUpdate = () => {
        calculatePosition();
      };
      
      window.addEventListener('scroll', handleUpdate, { passive: true });
      window.addEventListener('resize', handleUpdate, { passive: true });
      
      return () => {
        window.removeEventListener('scroll', handleUpdate);
        window.removeEventListener('resize', handleUpdate);
      };
    }
    
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || isMapFullscreen) return;
    const opener = document.activeElement;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen, isMapFullscreen]);

  // Monitor fullscreen state for hiding filter drawer
  useEffect(() => {
    const checkFullscreen = () => {
      const fullscreen = document.documentElement.hasAttribute('data-map-fullscreen');
      setIsMapFullscreen(fullscreen);
      // Auto-close filter drawer if map goes fullscreen
      if (fullscreen && isOpen) {
        onClose();
      }
    };

    checkFullscreen();

    const observer = new MutationObserver(checkFullscreen);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-map-fullscreen']
    });

    return () => observer.disconnect();
  }, [isOpen, onClose]);

  // Don't prevent body scroll for dropdown (unlike full-screen drawer)

  const handleClose = () => {
    // Apply filters when closing
    if (filtersRef.current) {
      filtersRef.current.applyFilters();
    }
    onClose();
  };

  // Close on escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close on scroll (same behavior as backdrop click)
  // BUT: Don't close if an input is focused (keyboard is open)
  useEffect(() => {
    if (!isOpen) return;

    let lastScrollY = window.scrollY;
    let scrollTimeout: NodeJS.Timeout | null = null;

    const handleScroll = () => {
      // Check if any input/textarea is currently focused (keyboard is open)
      const activeElement = document.activeElement;
      const isInputFocused = 
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLTextAreaElement;

      // Don't close if:
      // 1. An input is focused (keyboard is open)
      // 2. The scroll amount is very small (< 50px) - likely just keyboard adjustment
      const currentScrollY = window.scrollY;
      const scrollDelta = Math.abs(currentScrollY - lastScrollY);
      
      if (isInputFocused || scrollDelta < 50) {
        // Update last scroll position but don't close
        lastScrollY = currentScrollY;
        return;
      }

      // Clear existing timeout
      if (scrollTimeout) {
        clearTimeout(scrollTimeout);
      }

      // Debounce the close action to avoid closing on minor adjustments
      scrollTimeout = setTimeout(() => {
        if (isOpen) {
          handleClose();
        }
      }, 100);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (scrollTimeout) {
        clearTimeout(scrollTimeout);
      }
    };
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Don't render if map is in fullscreen mode
  if (isMapFullscreen) {
    return null;
  }

  return (
    <>
      {/* Semi-transparent backdrop for outside clicks */}
      {isOpen && (
        <div
          className="fixed inset-0 lg:hidden bg-black/30"
          style={{ zIndex: zIndex.backdrop }}
          onClick={(e) => {
            e.stopPropagation();
            handleClose();
          }}
          aria-hidden="true"
        />
      )}

      {/* Compact Filter Dropdown */}
      <div
        ref={panelRef}
        tabIndex={-1}
        inert={!isOpen}
        className={`fixed w-[calc(100vw-2rem)] max-w-md transform motion-safe:transition-all duration-300 ease-out lg:hidden ${
          isOpen ? 'translate-y-0 opacity-100 scale-100' : '-translate-y-4 opacity-0 scale-95 pointer-events-none'
        }`}
        style={{
          zIndex: zIndex.drawer,
          top: `${drawerPosition.top}px`,
          left: `${drawerPosition.left}px`,
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Filter studios"
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, input:enabled'))
            .filter(control => control.getClientRects().length > 0);
          const first = controls[0];
          const last = controls.at(-1);
          if (event.shiftKey && (event.target === first || event.target === event.currentTarget)) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && event.target === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <div className="relative overflow-y-auto overscroll-contain rounded-lg" style={{ maxHeight: `calc(100dvh - ${drawerPosition.top}px - 1rem - env(safe-area-inset-bottom))` }}>
          <button type="button" className="absolute top-0 right-2 min-h-11 px-2 text-sm font-medium text-brand-600" onClick={handleClose}>
            Done
          </button>
          <SearchFilters
            ref={filtersRef}
            initialFilters={initialFilters}
            onSearch={onSearch}
            onApplyFilter={onClose}
            isMobileModalOpen={isOpen}
            studioTypeCounts={studioTypeCounts}
            {...(onFilterByMapArea ? { onFilterByMapArea } : {})}
            {...(isFilteringByMapArea !== undefined ? { isFilteringByMapArea } : {})}
            {...(visibleMarkerCount !== undefined ? { visibleMarkerCount } : {})}
            {...(filterByMapAreaMaxMarkers !== undefined ? { filterByMapAreaMaxMarkers } : {})}
            {...(isMapReady !== undefined ? { isMapReady } : {})}
          />
        </div>

        {/* Arrow pointing up to Filters button */}
        <div className="absolute top-[-8px] left-2 w-4 h-4 bg-white border-l border-t border-gray-200 transform rotate-45" />
      </div>
    </>
  );
}
