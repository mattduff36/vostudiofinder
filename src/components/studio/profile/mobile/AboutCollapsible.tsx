/**
 * AboutCollapsible - Collapsible About Section for Mobile
 * 
 * Shows essential studio information:
 * - Description (full text)
 * - Studio types
 * - Equipment list (collapsible)
 * - Services offered (collapsible)
 * 
 * Only visible on mobile (< 768px), feature-gated by Phase 3.
 */
'use client';

import { useId, useState } from 'react';
import { ChevronDown, Wrench, Briefcase, type LucideIcon } from 'lucide-react';
import { cleanDescription } from '@/lib/utils/text';
import { formatStudioTypeLabel } from '@/lib/utils/studio-types';

interface AboutCollapsibleProps {
  aboutMe?: string | undefined;
  studioDescription?: string | undefined;
  equipmentList?: string | null | undefined;
  servicesOffered?: string | null | undefined;
  studioTypes: string[];
}

function ProfileDisclosure({ label, icon: Icon, content }: { label: string; icon: LucideIcon; content: string }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="px-4 py-1.5 border-b border-gray-100">
      <h2 className="!m-0 !text-sm !text-black !font-bold">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-2 w-full min-h-11 text-left"
          aria-expanded={expanded}
          aria-controls={id}
        >
          <Icon className="w-4 h-4 text-gray-600" aria-hidden="true" />
          {label}
          <ChevronDown className={`ml-auto w-4 h-4 text-gray-600 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </h2>
      <div id={id} hidden={!expanded} className="pb-3 text-sm text-gray-700 leading-relaxed whitespace-pre-line break-words">
        {content}
      </div>
    </div>
  );
}

export function AboutCollapsible({
  aboutMe,
  studioDescription,
  equipmentList,
  servicesOffered,
  studioTypes,
}: AboutCollapsibleProps) {
  // Clean equipment list and check if it has valid content after cleaning
  const cleanedEquipment = equipmentList ? cleanDescription(equipmentList) : '';
  const cleanedServices = servicesOffered ? cleanDescription(servicesOffered) : '';

  const cleanedAboutMe = aboutMe ? cleanDescription(aboutMe) : '';
  const cleanedStudioDescription = studioDescription ? cleanDescription(studioDescription) : '';

  return (
    <div className="md:hidden bg-white border-b border-gray-200">
      {/* About Me */}
      {cleanedAboutMe && (
        <div className="px-4 py-4 border-b border-gray-100">
          <h2 className="!text-sm !text-black !font-bold !mt-0 !mb-2">About Me</h2>
          <div className="text-sm text-gray-700 leading-relaxed whitespace-pre-line break-words">
            {cleanedAboutMe}
          </div>
        </div>
      )}

      {/* Studio Description */}
      {cleanedStudioDescription && (
        <div className="px-4 py-4 border-b border-gray-100">
          <h2 className="!text-sm !text-black !font-bold !mt-0 !mb-2">Studio Description</h2>
          <div className="text-sm text-gray-700 leading-relaxed whitespace-pre-line break-words">
            {cleanedStudioDescription}
          </div>
        </div>
      )}

      {/* Studio Types */}
      {studioTypes.length > 0 && (
        <div className="px-4 py-3 border-b border-gray-100">
          <h2 className="!text-sm !text-black !font-bold !mt-0 !mb-2">Studio Type</h2>
          <div className="flex flex-wrap gap-2">
            {studioTypes.map((type, index) => (
              <span
                key={index}
                className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-brand-50 text-brand-700"
              >
                {formatStudioTypeLabel(type)}
              </span>
            ))}
          </div>
        </div>
      )}

      {cleanedEquipment && <ProfileDisclosure label="Equipment" icon={Wrench} content={cleanedEquipment} />}
      {cleanedServices && <ProfileDisclosure label="Services Offered" icon={Briefcase} content={cleanedServices} />}
    </div>
  );
}
