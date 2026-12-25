'use client';

import { useEffect, useRef } from 'react';
import type { GoogleMapProps } from './GoogleMap';
import 'leaflet/dist/leaflet.css';

/** Review-only renderer for hosts outside the client's Google Maps origin list. */
export default function ReviewMap({ markers = [], center, zoom = 2, height, className, searchCenter, searchRadius, onBoundsChanged, area }: GoogleMapProps & {area?: boolean}) {
  const container = useRef<HTMLDivElement>(null);
  const latest = useRef({ markers, onBoundsChanged });
  latest.current = { markers, onBoundsChanged };
  const repaint = useRef<() => void>(() => {});
  useEffect(() => { repaint.current(); }, [markers]);
  const lat = center.lat;
  const lng = center.lng;
  const radius = searchCenter && searchRadius ? searchRadius * 1609.344 : 0;
  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    void import('leaflet').then(L => {
      if (!container.current || cancelled) return;
      const map = L.map(container.current, { scrollWheelZoom: false, maxZoom: 14, minZoom: 2 }).setView([lat, lng], zoom);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        noWrap: true,
      }).addTo(map);
      if (radius || area) {
        const circle = L.circle([lat, lng], { radius: radius || 300, color: '#9c060b', weight: 2 }).addTo(map);
        if (radius) map.fitBounds(circle.getBounds(), {padding:[12, 12]});
      }
      const pins = L.layerGroup().addTo(map);
      const draw = () => {
        pins.clearLayers();
        const groups = new Map<string, typeof markers>();
        for (const marker of latest.current.markers) {
          const { lat, lng } = marker.position;
          const point = map.project([lat, lng]);
          const key = map.getZoom() === 14 ? marker.id : Math.round(point.x / 36) + ':' + Math.round(point.y / 36);
          const group = groups.get(key) ?? [];
          group.push(marker);
          groups.set(key, group);
        }
        for (const group of groups.values()) {
          const first = group[0]!;
          const pos: [number, number] = [first.position.lat, first.position.lng];
          const many = group.length > 1;
          const label = many ? group.length + ' studios. Zoom in' : first.title;
          const icon = L.divIcon({className:'vsf-review-pin', iconSize:[30,30],
            html: '<span style="display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#ac1019;color:white;border:2px solid white;font:bold 13px system-ui;box-shadow:0 2px 5px #0005">' + (many ? group.length : '●') + '</span>'});
          const pin = L.marker(pos, { icon, title: label, keyboard: true }).addTo(pins);
          pin.getElement()?.setAttribute('aria-label', label);
          pin.on('click', () => {
            if (many) map.setView(pos, map.getZoom() + 2);
            else {
              const rect = pin.getElement()?.getBoundingClientRect();
              first.onClick?.({clientX: rect?.left ?? 0, clientY: rect?.top ?? 0});
            }
          });
        }
        const bounds = map.getBounds();
        latest.current.onBoundsChanged?.({ north: bounds.getNorth(), south: bounds.getSouth(), east: bounds.getEast(), west: bounds.getWest() });
      };
      repaint.current = draw;
      map.on('moveend', draw);
      draw();
      const observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(container.current);
      cleanup = () => { observer.disconnect(); map.remove(); repaint.current = () => {}; };
    });
    return () => { cancelled = true; cleanup(); };
  }, [lat, lng, zoom, radius, area]);
  return <div data-testid="review-map" ref={container} style={{height, width: '100%', zIndex: 1}} className={className} />;
}
