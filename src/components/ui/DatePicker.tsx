'use client';

/**
 * Afzal Healthcare — Premium Date & Time Picker Component
 * Interactive calendar modal popover with Lucide icons, month navigation, and time selection.
 */

import React, { useState, useRef, useEffect, useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Calendar as CalendarIcon, Clock, ChevronLeft, ChevronRight, ChevronDown, X, AlertCircle } from 'lucide-react';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';

export function parseLocalCalendarDate(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

interface DatePickerProps {
  label?: string;
  value: string; // ISO date string or datetime-local format 'YYYY-MM-DDTHH:mm'
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  includeTime?: boolean;
  showTimePicker?: boolean;
  timezoneLabel?: string;
  helperText?: string;
  error?: string;
  className?: string;
  required?: boolean;
  ariaLabel?: string;
}

export function DatePicker({
  label,
  value,
  onChange,
  placeholder,
  disabled = false,
  includeTime = false,
  showTimePicker,
  timezoneLabel,
  helperText,
  error,
  className = '',
  required = false,
  ariaLabel,
}: DatePickerProps) {
  const locale = useLocale();
  const tCommon = useTranslations('common');
  const resolvedPlaceholder = placeholder ?? tCommon('selectDate');
  const hasTimePicker = showTimePicker !== undefined ? showTimePicker : includeTime;
  const [isOpen, setIsOpen] = useState(false);
  const [alignEnd, setAlignEnd] = useState(false);
  const [pickerView, setPickerView] = useState<'days' | 'years' | 'months'>('days');
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const controlId = useId();
  const labelId = useId();
  const descId = useId();
  const timeInputId = useId();

  // Selected date object parsing
  const parsedDate = value ? parseLocalCalendarDate(value) : new Date();
  const initialDate = !isNaN(parsedDate.getTime()) ? parsedDate : new Date();
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth()); // 0-indexed
  const [selectedTime, setSelectedTime] = useState(
    value && value.includes('T') ? value.split('T')[1].slice(0, 5) : '10:00'
  );

  useEffect(() => {
    if (value) {
      const d = parseLocalCalendarDate(value);
      if (!isNaN(d.getTime())) {
        queueMicrotask(() => {
          setViewYear(d.getFullYear());
          setViewMonth(d.getMonth());
          if (value.includes('T')) {
            setSelectedTime(value.split('T')[1].slice(0, 5));
          }
        });
      }
    }
  }, [value]);

  // Close popover on click outside or escape (only mounted while open)
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen]);

  const localeTag = LOCALE_META[normalizeLocale(locale)].intlTag;

  const MONTH_NAMES = Array.from({ length: 12 }, (_, idx) =>
    new Intl.DateTimeFormat(localeTag, { month: 'long' }).format(new Date(2024, idx, 1))
  );

  const DAYS_OF_WEEK = Array.from({ length: 7 }, (_, idx) =>
    new Intl.DateTimeFormat(localeTag, { weekday: 'short' }).format(new Date(2024, 0, 7 + idx))
  );

  // Days calculations
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();

  const handleToggleOpen = () => {
    if (disabled) return;
    if (!isOpen) {
      if (typeof window !== 'undefined' && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const isRtl = getComputedStyle(containerRef.current).direction === 'rtl';
        const popoverWidth = Math.min(336, window.innerWidth - 32);
        if (isRtl) {
          setAlignEnd(rect.right - popoverWidth < 0 && rect.left + popoverWidth <= window.innerWidth);
        } else {
          setAlignEnd(rect.left + popoverWidth > window.innerWidth && rect.right >= popoverWidth);
        }
      }
      if (value) {
        const d = parseLocalCalendarDate(value);
        if (!isNaN(d.getTime())) {
          setViewYear(d.getFullYear());
          setViewMonth(d.getMonth());
        }
      }
    }
    setPickerView('days');
    setIsOpen(!isOpen);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(viewYear - 1);
    } else {
      setViewMonth(viewMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(viewYear + 1);
    } else {
      setViewMonth(viewMonth + 1);
    }
  };

  const handleDaySelect = (day: number) => {
    const m = String(viewMonth + 1).padStart(2, '0');
    const d = String(day).padStart(2, '0');
    const dateStr = `${viewYear}-${m}-${d}`;

    if (hasTimePicker) {
      onChange(`${dateStr}T${selectedTime}`);
    } else {
      onChange(dateStr);
    }
    if (!hasTimePicker) {
      setIsOpen(false);
      triggerRef.current?.focus();
    }
  };

  const handleTimeChange = (newTime: string) => {
    setSelectedTime(newTime);
    if (value) {
      const datePart = value.split('T')[0];
      onChange(`${datePart}T${newTime}`);
    }
  };

  const formatDisplay = () => {
    if (!value) return '';
    const d = parseLocalCalendarDate(value);
    if (isNaN(d.getTime())) return value;
    if (hasTimePicker) {
      return d.toLocaleString(localeTag, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return d.toLocaleDateString(localeTag, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <div className={`space-y-1.5 ${className}`} ref={containerRef}>
      {label && (
        <label id={labelId} htmlFor={controlId} className="block text-xs font-semibold text-surface-600">
          {label} {required && <span className="text-danger-600" aria-hidden="true">*</span>}
        </label>
      )}

      <div className="relative">
        {/* Trigger input button */}
        <button
          ref={triggerRef}
          id={controlId}
          type="button"
          onClick={handleToggleOpen}
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-labelledby={label ? labelId : undefined}
          aria-label={!label ? ariaLabel : undefined}
          aria-describedby={error || helperText ? descId : undefined}
          className={`
            w-full min-h-[44px] px-3 py-2 ${value && !disabled ? 'pe-10' : ''} rounded-md border text-sm text-start flex items-center justify-between gap-2 transition-colors
            ${
              disabled
                ? 'bg-surface-100 border-surface-200 text-surface-500 cursor-not-allowed'
                : isOpen
                ? 'bg-white border-primary-600 text-surface-900'
                : error
                ? 'bg-white border-danger-500 text-surface-900 hover:border-danger-600'
                : 'bg-white border-surface-400 text-surface-900 hover:border-surface-600'
            }
          `}
        >
          <div className="flex items-center gap-2 min-w-0">
            <CalendarIcon className="w-4 h-4 text-surface-500 shrink-0" aria-hidden="true" />
            <span className={`truncate ${!value ? 'text-surface-500 font-normal' : 'font-normal text-surface-900'}`}>
              {formatDisplay() || resolvedPlaceholder}
            </span>
          </div>

          {!value && hasTimePicker && (
            <Clock className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
          )}
        </button>

        {value && !disabled && (
          <button
            type="button"
            aria-label={tCommon('clearDate')}
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              triggerRef.current?.focus();
            }}
            className="absolute end-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-9 h-9 after:content-[''] after:absolute after:-inset-1 text-surface-500 hover:text-surface-700 rounded-md"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        {/* Calendar Popover */}
        {isOpen && (
          <div
            role="dialog"
            aria-label={label || ariaLabel || resolvedPlaceholder}
            className={`absolute z-50 ${
              alignEnd ? 'end-0' : 'start-0'
            } mt-1 bg-white border border-surface-200 rounded-lg shadow-md p-3 w-[min(21rem,calc(100vw-2rem))] space-y-3 animate-scale-in`}
          >
            {/* Header: Month & Year Navigator */}
            <div className="flex items-center justify-between pb-2 border-b border-surface-100">
              <button
                type="button"
                aria-label={tCommon('previousMonth')}
                onClick={handlePrevMonth}
                className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-surface-900 rounded-md hover:bg-surface-100 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-expanded={pickerView !== 'days'}
                onClick={() => setPickerView((v) => (v === 'days' ? 'years' : 'days'))}
                className="inline-flex items-center gap-1 px-2.5 min-h-[44px] rounded-md text-sm font-semibold text-surface-900 hover:bg-surface-100 transition-colors"
              >
                <span>{MONTH_NAMES[viewMonth]} {viewYear}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-surface-500 transition-transform ${pickerView !== 'days' ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                aria-label={tCommon('nextMonth')}
                onClick={handleNextMonth}
                className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-surface-900 rounded-md hover:bg-surface-100 transition-colors"
              >
                <ChevronRight className="w-4 h-4 rtl-flip" aria-hidden="true" />
              </button>
            </div>

            {pickerView === 'years' && (
              <div className="grid grid-cols-4 gap-1 max-h-52 overflow-y-auto pe-1">
                {Array.from({ length: new Date().getFullYear() + 15 - 1920 + 1 }, (_, i) => new Date().getFullYear() + 15 - i).map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    aria-pressed={yr === viewYear}
                    aria-current={yr === new Date().getFullYear() ? 'true' : undefined}
                    onClick={() => {
                      setViewYear(yr);
                      setPickerView('months');
                    }}
                    className={`min-h-11 rounded-md text-xs font-medium tabular-nums transition-colors ${
                      yr === viewYear
                        ? 'bg-primary-600 text-white font-semibold'
                        : 'text-surface-700 hover:bg-surface-100'
                    }`}
                  >
                    {yr}
                  </button>
                ))}
              </div>
            )}

            {pickerView === 'months' && (
              <div className="grid grid-cols-3 gap-1.5">
                {MONTH_NAMES.map((mName, idx) => (
                  <button
                    key={mName}
                    type="button"
                    aria-pressed={idx === viewMonth}
                    aria-current={
                      idx === new Date().getMonth() && viewYear === new Date().getFullYear()
                        ? 'true'
                        : undefined
                    }
                    onClick={() => {
                      setViewMonth(idx);
                      setPickerView('days');
                    }}
                    className={`min-h-11 px-2 rounded-md text-xs font-medium truncate transition-colors ${
                      idx === viewMonth
                        ? 'bg-primary-600 text-white font-semibold'
                        : 'text-surface-700 hover:bg-surface-100'
                    }`}
                  >
                    {mName}
                  </button>
                ))}
              </div>
            )}

            {pickerView === 'days' && (
              <>
                {/* Days of Week Header */}
                <div className="grid grid-cols-7 gap-0.5 text-center">
                  {DAYS_OF_WEEK.map((d) => (
                    <span key={d} className="text-xs font-semibold text-surface-500 uppercase">
                      {d}
                    </span>
                  ))}
                </div>

                {/* Calendar Days Grid */}
                <div className="grid grid-cols-7 gap-0.5">
                  {/* Empty padding for first week offset */}
                  {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                    <div key={`empty-${i}`} />
                  ))}

                  {/* Days numbers */}
                  {Array.from({ length: daysInMonth }).map((_, i) => {
                    const day = i + 1;
                    const m = String(viewMonth + 1).padStart(2, '0');
                    const dStr = String(day).padStart(2, '0');
                    const dateKey = `${viewYear}-${m}-${dStr}`;

                    const isSelected = Boolean(value && value.startsWith(dateKey));
                    const isToday =
                      new Date().getDate() === day &&
                      new Date().getMonth() === viewMonth &&
                      new Date().getFullYear() === viewYear;

                    return (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={isSelected}
                        aria-current={isToday ? 'date' : undefined}
                        aria-label={new Intl.DateTimeFormat(localeTag, {
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        }).format(new Date(viewYear, viewMonth, day))}
                        onClick={() => handleDaySelect(day)}
                        className={`
                          w-full min-h-[44px] rounded-md text-[13px] font-medium tabular-nums flex items-center justify-center transition-colors
                          ${
                            isSelected
                              ? 'bg-primary-600 text-white font-semibold'
                              : isToday
                              ? 'border border-primary-500 text-primary-700 bg-primary-50'
                              : 'text-surface-700 hover:bg-surface-100'
                          }
                        `}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {/* Time Picker Controls (If hasTimePicker is true) */}
            {hasTimePicker && (
              <div className="pt-3 border-t border-surface-100 flex items-center justify-between gap-2">
                <label htmlFor={timeInputId} className="text-xs font-semibold text-surface-600 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                  <span>{tCommon('timeLabel')}{timezoneLabel ? ` (${timezoneLabel})` : ''}:</span>
                </label>
                <input
                  id={timeInputId}
                  type="time"
                  value={selectedTime}
                  onChange={(e) => handleTimeChange(e.target.value)}
                  className="px-2 py-1.5 min-h-[44px] bg-surface-50 border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 focus:border-primary-600"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {helperText && !error && (
        <p id={descId} className="text-[13px] text-surface-600">
          {helperText}
        </p>
      )}
      {error && (
        <p id={descId} role="alert" className="text-[13px] text-danger-600 font-medium mt-1 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
