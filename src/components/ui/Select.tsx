'use client';

/**
 * Afzal Healthcare — Select Dropdown Component
 * Clean institutional select control with 6px radius, restrained typography, and keyboard support.
 */

import React, { useState, useRef, useEffect, useId, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Check, Search, X, AlertCircle } from 'lucide-react';
import { resolveNextActiveOptionIndex } from '@/lib/ui/combobox';

export interface SelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  description?: string;
  disabled?: boolean;
}

interface SelectProps {
  label?: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  error?: string;
  helperText?: string;
  icon?: React.ReactNode;
  className?: string;
  required?: boolean;
  ariaLabel?: string;
  'aria-label'?: string;
}

export function Select({
  label,
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  searchable = false,
  error,
  helperText,
  icon,
  className = '',
  required = false,
  ariaLabel,
  'aria-label': ariaLabelAttr,
}: SelectProps) {
  const resolvedAriaLabel = ariaLabel ?? ariaLabelAttr;
  const tCommon = useTranslations('common');
  const resolvedPlaceholder = placeholder ?? tCommon('selectPlaceholder');
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const controlId = useId();
  const labelId = useId();
  const descId = useId();
  const listboxId = useId();

  const selectedOption = options.find((opt) => opt.value === value);

  const filterByTerm = (term: string) => {
    const q = term.toLowerCase();
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.description && opt.description.toLowerCase().includes(q))
    );
  };

  const filteredOptions = filterByTerm(searchTerm);
  const activeOptionId =
    isOpen && activeIndex >= 0 && activeIndex < filteredOptions.length
      ? `${listboxId}-option-${activeIndex}`
      : undefined;

  const closeDropdown = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    setSearchTerm('');
    setActiveIndex(-1);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const containerEl = containerRef.current;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeDropdown(false);
      }
    };
    const handleFocusOut = (event: FocusEvent) => {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && containerRef.current && !containerRef.current.contains(nextTarget)) {
        closeDropdown(false);
      }
    };
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeDropdown(true);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleDocumentKeyDown, true);
    containerEl?.addEventListener('focusout', handleFocusOut);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleDocumentKeyDown, true);
      containerEl?.removeEventListener('focusout', handleFocusOut);
    };
  }, [isOpen, closeDropdown]);

  useEffect(() => {
    if (isOpen && activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [isOpen, activeIndex]);

  const handleSelect = (optionValue: string, restoreFocus = false) => {
    onChange(optionValue);
    closeDropdown(restoreFocus);
  };

  const openWithInitialActive = (preferLast = false) => {
    if (disabled) return;
    const selectedIdx = filteredOptions.findIndex(
      (opt) => opt.value === value && !opt.disabled
    );
    let nextIdx = selectedIdx;
    if (nextIdx < 0) {
      nextIdx = resolveNextActiveOptionIndex({
        currentIndex: -1,
        count: filteredOptions.length,
        key: preferLast ? 'ArrowUp' : 'ArrowDown',
        isDisabled: (idx) => Boolean(filteredOptions[idx]?.disabled),
      });
    }
    setIsOpen(true);
    setActiveIndex(nextIdx);
  };

  const handleComboboxKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openWithInitialActive(event.key === 'ArrowUp');
      }
      return;
    }

    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      const nextIdx = resolveNextActiveOptionIndex({
        currentIndex: activeIndex,
        count: filteredOptions.length,
        key: event.key,
        isDisabled: (idx) => Boolean(filteredOptions[idx]?.disabled),
      });
      setActiveIndex(nextIdx);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIndex >= 0 && activeIndex < filteredOptions.length) {
        const activeOption = filteredOptions[activeIndex];
        if (activeOption && !activeOption.disabled) {
          handleSelect(activeOption.value, true);
        }
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDropdown(true);
    }
  };

  const handleSearchChange = (nextTerm: string) => {
    setSearchTerm(nextTerm);
    const nextFiltered = filterByTerm(nextTerm);
    setActiveIndex(
      resolveNextActiveOptionIndex({
        currentIndex: -1,
        count: nextFiltered.length,
        key: 'ArrowDown',
        isDisabled: (idx) => Boolean(nextFiltered[idx]?.disabled),
      })
    );
  };

  return (
    <div className={`space-y-1.5 ${className}`} ref={containerRef}>
      {label && (
        <label id={labelId} htmlFor={controlId} className="block text-xs font-semibold text-surface-600">
          {label} {required && <span className="text-danger-600" aria-hidden="true">*</span>}
        </label>
      )}

      <div className="relative">
        <button
          ref={triggerRef}
          id={controlId}
          type="button"
          onClick={() => {
            if (disabled) return;
            if (isOpen) {
              closeDropdown(false);
            } else {
              openWithInitialActive(false);
            }
          }}
          onKeyDown={handleComboboxKeyDown}
          disabled={disabled}
          role={searchable ? undefined : 'combobox'}
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-haspopup="listbox"
          aria-activedescendant={!searchable ? activeOptionId : undefined}
          aria-labelledby={label ? labelId : undefined}
          aria-label={!label ? resolvedAriaLabel : undefined}
          aria-invalid={!searchable && error ? 'true' : undefined}
          aria-describedby={error || helperText ? descId : undefined}
          className={`
            w-full min-h-[44px] px-3 py-2 rounded-md border text-sm text-start flex items-center justify-between gap-2 transition-colors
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
            {icon && <span className="text-surface-500 shrink-0" aria-hidden="true">{icon}</span>}
            {selectedOption?.icon && <span className="shrink-0" aria-hidden="true">{selectedOption.icon}</span>}

            <span className={`truncate ${!selectedOption ? 'text-surface-500 font-normal' : 'font-normal text-surface-900'}`}>
              {selectedOption ? selectedOption.label : resolvedPlaceholder}
            </span>
          </div>

          <ChevronDown
            aria-hidden="true"
            className={`w-4 h-4 text-surface-500 shrink-0 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-surface-700' : ''
            }`}
          />
        </button>

        {isOpen && (
          <div
            onKeyDown={handleComboboxKeyDown}
            className="absolute z-50 inset-x-0 mt-1 bg-white border border-surface-200 rounded-lg shadow-md max-h-60 overflow-hidden flex flex-col animate-scale-in"
          >
            {searchable && (
              <div className="p-2 border-b border-surface-100 bg-surface-50 shrink-0">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-surface-500 absolute start-2.5 pointer-events-none" aria-hidden="true" />
                  <input
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={isOpen}
                    aria-controls={listboxId}
                    aria-activedescendant={activeOptionId}
                    aria-label={tCommon('filterOptionsAria')}
                    placeholder={tCommon('filterOptionsPlaceholder')}
                    value={searchTerm}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    className="w-full ps-8 pe-10 py-2 min-h-[44px] bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:border-primary-600"
                    autoFocus
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => handleSearchChange('')}
                      aria-label={tCommon('clearFilter')}
                      className="absolute end-1.5 inline-flex items-center justify-center w-8 h-8 after:content-[''] after:absolute after:-inset-1.5 text-surface-500 hover:text-surface-700"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div id={listboxId} className="overflow-y-auto p-1 space-y-0.5" role="listbox">
              {filteredOptions.length > 0 ? (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={`${listboxId}-option-${idx}`}
                      type="button"
                      tabIndex={-1}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={opt.disabled || undefined}
                      disabled={opt.disabled}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(idx);
                      }}
                      onClick={() => !opt.disabled && handleSelect(opt.value, true)}
                      className={`
                        w-full min-h-[44px] px-3 py-2 rounded-md text-sm flex items-center justify-between gap-2 transition-colors text-start
                        ${
                          opt.disabled
                            ? 'opacity-50 cursor-not-allowed text-surface-400'
                            : isSelected
                            ? 'bg-primary-50 text-primary-900 font-medium'
                            : isActive
                            ? 'bg-surface-100 text-surface-900 font-normal'
                            : 'hover:bg-surface-100 text-surface-700 font-normal'
                        }
                        ${isActive && !opt.disabled ? 'ring-1 ring-inset ring-primary-400' : ''}
                      `}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {opt.icon && <span className="shrink-0" aria-hidden="true">{opt.icon}</span>}
                        <div className="min-w-0">
                          <p className="truncate">{opt.label}</p>
                          {opt.description && (
                            <p className="text-xs text-surface-500 font-normal truncate mt-0.5">
                              {opt.description}
                            </p>
                          )}
                        </div>
                      </div>

                      {isSelected && <Check className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })
              ) : (
                <div className="p-4 text-center text-sm text-surface-500">{tCommon('noMatchingOptions')}</div>
              )}
            </div>
          </div>
        )}
      </div>

      {error && (
        <p id={descId} role="alert" className="text-[13px] text-danger-600 mt-1 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {!error && helperText && (
        <p id={descId} className="text-[13px] text-surface-600 mt-1">
          {helperText}
        </p>
      )}
    </div>
  );
}
