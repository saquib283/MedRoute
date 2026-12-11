/**
 * Afzal Healthcare — Input Component
 * Clean institutional form input with 6px radius, medium label weight, and 44px height.
 */

import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  icon?: React.ReactNode;
  endAdornment?: React.ReactNode;
  helperText?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, icon, endAdornment, helperText, className = '', id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id || generatedId;

    return (
      <div className="space-y-1.5">
        <label
          htmlFor={inputId}
          className="block text-[13px] font-medium text-surface-700"
        >
          {label}
          {props.required && (
            <span className="text-danger-600 ms-0.5">*</span>
          )}
        </label>

        <div className="relative">
          {icon && (
            <div className="absolute inset-y-0 start-0 ps-3 flex items-center pointer-events-none text-surface-500" aria-hidden="true">
              {icon}
            </div>
          )}

          <input
            ref={ref}
            id={inputId}
            className={`
              w-full min-h-[44px] px-3 py-2 text-sm
              ${icon ? 'ps-9' : ''}
              ${endAdornment ? 'pe-11' : ''}
              bg-white border rounded-md
              text-surface-900 placeholder:text-surface-500
              disabled:bg-surface-100 disabled:text-surface-500
              transition-colors duration-150
              focus:outline-none focus:border-primary-600
              ${
                error
                  ? 'border-danger-500 focus:border-danger-600'
                  : 'border-surface-400 hover:border-surface-600 focus:border-primary-600'
              }
              ${className}
            `}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={
              error
                ? `${inputId}-error`
                : helperText
                  ? `${inputId}-helper`
                  : undefined
            }
            {...props}
          />

          {endAdornment && (
            <div className="absolute inset-y-0 end-0 flex items-center">
              {endAdornment}
            </div>
          )}
        </div>

        {error && (
          <p
            id={`${inputId}-error`}
            className="text-[13px] text-danger-600 flex items-center gap-1"
            role="alert"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}

        {helperText && !error && (
          <p
            id={`${inputId}-helper`}
            className="text-[13px] text-surface-600"
          >
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
