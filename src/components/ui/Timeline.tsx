'use client';

import React from 'react';
import { Check } from 'lucide-react';

interface TimelineEvent {
  id: string;
  title: string;
  description?: string;
  date: string;
  status: 'completed' | 'active' | 'upcoming' | 'cancelled';
  icon?: React.ReactNode;
  meta?: string;
}

interface TimelineProps {
  events: TimelineEvent[];
  className?: string;
}

export function Timeline({ events, className = '' }: TimelineProps) {
  return (
    <div className={`relative ${className}`}>
      {/* Vertical line */}
      <div className="absolute start-[19px] top-3 bottom-3 w-0.5 bg-surface-200" aria-hidden="true" />

      <div className="space-y-0">
        {events.map((event) => (
          <div key={event.id} className="relative flex gap-4 pb-7 last:pb-0">
            {/* Dot / Icon */}
            <div className="relative z-10 shrink-0">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center border-2 ${
                event.status === 'completed'
                  ? 'bg-success-50 border-success-500 text-success-600'
                  : event.status === 'active'
                  ? 'bg-primary-50 border-primary-600 text-primary-700 ring-4 ring-primary-100'
                  : event.status === 'cancelled'
                  ? 'bg-danger-50 border-danger-300 text-danger-600'
                  : 'bg-surface-50 border-surface-300 text-surface-500'
              }`}>
                {event.icon || (
                  event.status === 'completed' ? (
                    <Check className="w-4 h-4" aria-hidden="true" />
                  ) : event.status === 'active' ? (
                    <div className="w-2.5 h-2.5 rounded-full bg-primary-600" />
                  ) : (
                    <div className="w-2 h-2 rounded-full bg-surface-400" />
                  )
                )}
              </div>
            </div>

            {/* Content */}
            <div className={`flex-1 min-w-0 pt-1.5 ${event.status === 'upcoming' ? 'opacity-75' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <h4 className={`text-sm font-semibold ${
                  event.status === 'active' ? 'text-primary-700' : 'text-surface-900'
                }`}>
                  {event.title}
                </h4>
                <time className="text-xs text-surface-500 font-medium whitespace-nowrap shrink-0 tabular-nums">
                  {event.date}
                </time>
              </div>
              {event.description && (
                <p className="text-xs text-surface-600 mt-0.5 leading-relaxed">{event.description}</p>
              )}
              {event.meta && (
                <span className="inline-block mt-1.5 text-xs font-semibold text-surface-600 bg-surface-100 px-2 py-0.5 rounded">
                  {event.meta}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
