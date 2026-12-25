'use client';

import { Check } from 'lucide-react';

interface SignupProgressIndicatorProps {
  currentStep: 'signup' | 'username' | 'payment' | 'profile';
}

const STEPS = [
  { id: 'signup', label: 'Sign Up', number: 1 },
  { id: 'username', label: 'Username', number: 2 },
  { id: 'payment', label: 'Membership', number: 3 },
  { id: 'profile', label: 'Profile', number: 4 },
];

export function SignupProgressIndicator({ currentStep }: SignupProgressIndicatorProps) {
  const currentStepIndex = STEPS.findIndex(step => step.id === currentStep);

  return (
    <div className="w-full max-w-2xl mx-auto mb-8">
      <div className="grid grid-cols-4 items-start max-w-md mx-auto">
        {STEPS.map((step, index) => {
          const isCompleted = index < currentStepIndex;
          const isCurrent = index === currentStepIndex;
          const isUpcoming = index > currentStepIndex;

          return (
            <div key={step.id} className="relative min-w-0" aria-current={isCurrent ? 'step' : undefined}>
              {/* Step Circle */}
              <div className="flex flex-col items-center">
                <div
                  className={`
                    w-10 h-10 rounded-full flex items-center justify-center font-semibold text-sm
                    motion-safe:transition-colors duration-300
                    ${isCompleted ? 'bg-green-700 text-white' : ''}
                    ${isCurrent ? 'bg-brand-600 text-white ring-4 ring-brand-200' : ''}
                    ${isUpcoming ? 'bg-gray-200 text-gray-700' : ''}
                  `}
                >
                  {isCompleted ? (
                    <><Check className="w-5 h-5" aria-hidden="true" /><span className="sr-only">Completed</span></>
                  ) : (
                    step.number
                  )}
                </div>
                <span
                  className={`
                    mt-2 max-w-full [overflow-wrap:anywhere] text-[11px] sm:text-xs font-medium text-center
                    ${isCurrent ? 'text-brand-600' : ''}
                    ${isCompleted ? 'text-green-700' : ''}
                    ${isUpcoming ? 'text-gray-600' : ''}
                  `}
                >
                  {step.label}
                </span>
              </div>

              {/* Connector Line */}
              {index < STEPS.length - 1 && (
                <div
                  className={`
                    absolute top-[18px] left-[calc(50%+24px)] w-[calc(100%-48px)] h-1 motion-safe:transition-colors duration-300
                    ${isCompleted ? 'bg-green-600' : 'bg-gray-200'}
                  `}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
