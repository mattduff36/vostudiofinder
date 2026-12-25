'use client';

import { useId } from 'react';
import { colors } from '@/lib/theme';

interface RadiusSliderProps {
  radius: number;
  onChange: (miles: number) => void;
  onDark?: boolean;
}

// Each quarter of the track covers a different distance.
function positionFor(miles: number) {
  if (miles <= 5) return (miles - 1) * 25 / 4;
  if (miles <= 10) return 25 + (miles - 5) * 5;
  if (miles <= 25) return 50 + (miles - 10) * 25 / 15;
  return 75 + (miles - 25);
}

function milesFor(position: number) {
  if (position <= 25) return Math.round(1 + position * 4 / 25);
  if (position <= 50) return Math.round(5 + (position - 25) / 5);
  if (position <= 75) return Math.round(10 + (position - 50) * 15 / 25);
  return 25 + (position - 75);
}

export function RadiusSlider({ radius, onChange, onDark = false }: RadiusSliderProps) {
  const id = useId();
  const position = positionFor(radius);
  const valueText = `${radius} ${radius === 1 ? 'mile' : 'miles'}`;

  return (
    <div className={onDark ? 'text-white' : 'text-gray-900'}>
      <label htmlFor={id} className="block text-sm font-medium">
        Search radius<span aria-hidden="true">: <strong>{valueText}</strong></span>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={position}
        aria-valuetext={valueText}
        onChange={event => onChange(milesFor(event.currentTarget.valueAsNumber))}
        onKeyDown={event => {
          // Native one-percent steps can round back to the same mile indefinitely.
          const increase = event.key === 'ArrowRight' || event.key === 'ArrowUp';
          if (!increase && event.key !== 'ArrowLeft' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const next = Math.max(1, Math.min(50, radius + (increase ? 1 : -1)));
          if (next !== radius) onChange(next);
        }}
        className={`slider block w-full !h-10 !opacity-100 cursor-pointer touch-pan-y focus-visible:ring-2 ${
          onDark ? 'focus-visible:ring-white' : 'focus-visible:ring-brand-600'
        }`}
        style={{
          background: `linear-gradient(to right, ${colors.primary} ${position}%, ${colors.textLight} ${position}%) center / 100% 8px no-repeat`,
        }}
      />
      <div aria-hidden="true" className={`flex justify-between text-xs ${onDark ? 'text-white' : 'text-gray-600'}`}>
        {[1, 5, 10, 25, 50].map(miles => <span key={miles}>{miles}mi</span>)}
      </div>
    </div>
  );
}
