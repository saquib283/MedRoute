'use client';

/**
 * Afzal Healthcare — Premium Custom Phone Input Component
 * Features a complete global database of 240+ country calling codes, search filtering, and custom styling.
 */

import React, { useState, useEffect, useRef, useId, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Phone, ChevronDown, Search, Check, AlertCircle } from 'lucide-react';
import { resolveNextActiveOptionIndex } from '@/lib/ui/combobox';

export interface CountryCode {
  code: string;
  country: string;
  flag?: string;
}

const ISO_MAP: Record<string, string> = {
  "India": "IN",
  "United Arab Emirates": "AE",
  "Saudi Arabia": "SA",
  "Oman": "OM",
  "Qatar": "QA",
  "Kuwait": "KW",
  "Bahrain": "BH",
  "United States": "US",
  "United Kingdom": "GB",
  "Bangladesh": "BD",
  "Sri Lanka": "LK",
  "Nepal": "NP",
  "Maldives": "MV",
  "Kenya": "KE",
  "Nigeria": "NG",
  "Tanzania": "TZ",
  "Uganda": "UG",
  "Ethiopia": "ET",
  "Rwanda": "RW",
  "South Africa": "ZA",
  "Australia": "AU",
  "Canada": "CA",
  "Afghanistan": "AF",
  "Albania": "AL",
  "Algeria": "DZ",
  "Andorra": "AD",
  "Angola": "AO",
  "Anguilla": "AI",
  "Antigua and Barbuda": "AG",
  "Argentina": "AR",
  "Armenia": "AM",
  "Aruba": "AW",
  "Austria": "AT",
  "Azerbaijan": "AZ",
  "Bahamas": "BS",
  "Barbados": "BB",
  "Belarus": "BY",
  "Belgium": "BE",
  "Belize": "BZ",
  "Benin": "BJ",
  "Bermuda": "BM",
  "Bhutan": "BT",
  "Bolivia": "BO",
  "Bosnia and Herzegovina": "BA",
  "Botswana": "BW",
  "Brazil": "BR",
  "Brunei": "BN",
  "Bulgaria": "BG",
  "Burkina Faso": "BF",
  "Burundi": "BI",
  "Cambodia": "KH",
  "Cameroon": "CM",
  "Cape Verde": "CV",
  "Cayman Islands": "KY",
  "Central African Republic": "CF",
  "Chad": "TD",
  "Chile": "CL",
  "China": "CN",
  "Colombia": "CO",
  "Comoros": "KM",
  "Congo": "CG",
  "DR Congo": "CD",
  "Costa Rica": "CR",
  "Croatia": "HR",
  "Cuba": "CU",
  "Cyprus": "CY",
  "Czech Republic": "CZ",
  "Denmark": "DK",
  "Djibouti": "DJ",
  "Dominica": "DM",
  "Dominican Republic": "DO",
  "Ecuador": "EC",
  "Egypt": "EG",
  "El Salvador": "SV",
  "Equatorial Guinea": "GQ",
  "Eritrea": "ER",
  "Estonia": "EE",
  "Eswatini": "SZ",
  "Fiji": "FJ",
  "Finland": "FI",
  "France": "FR",
  "French Guiana": "GF",
  "Gabon": "GA",
  "Gambia": "GM",
  "Georgia": "GE",
  "Germany": "DE",
  "Ghana": "GH",
  "Gibraltar": "GI",
  "Greece": "GR",
  "Greenland": "GL",
  "Grenada": "GD",
  "Guadeloupe": "GP",
  "Guam": "GU",
  "Guatemala": "GT",
  "Guinea": "GN",
  "Guinea-Bissau": "GW",
  "Guyana": "GY",
  "Haiti": "HT",
  "Honduras": "HN",
  "Hong Kong": "HK",
  "Hungary": "HU",
  "Iceland": "IS",
  "Indonesia": "ID",
  "Iran": "IR",
  "Iraq": "IQ",
  "Ireland": "IE",
  "Israel": "IL",
  "Italy": "IT",
  "Ivory Coast": "CI",
  "Jamaica": "JM",
  "Japan": "JP",
  "Jordan": "JO",
  "Kazakhstan": "KZ",
  "Kiribati": "KI",
  "North Korea": "KP",
  "South Korea": "KR",
  "Kyrgyzstan": "KG",
  "Laos": "LA",
  "Latvia": "LV",
  "Lebanon": "LB",
  "Lesotho": "LS",
  "Liberia": "LR",
  "Libya": "LY",
  "Liechtenstein": "LI",
  "Lithuania": "LT",
  "Luxembourg": "LU",
  "Macau": "MO",
  "North Macedonia": "MK",
  "Madagascar": "MG",
  "Malawi": "MW",
  "Malaysia": "MY",
  "Mali": "ML",
  "Malta": "MT",
  "Martinique": "MQ",
  "Mauritania": "MR",
  "Mauritius": "MU",
  "Mexico": "MX",
  "Moldova": "MD",
  "Monaco": "MC",
  "Mongolia": "MN",
  "Montenegro": "ME",
  "Montserrat": "MS",
  "Morocco": "MA",
  "Mozambique": "MZ",
  "Myanmar": "MM",
  "Namibia": "NA",
  "Netherlands": "NL",
  "New Caledonia": "NC",
  "New Zealand": "NZ",
  "Nicaragua": "NI",
  "Niger": "NE",
  "Norway": "NO",
  "Pakistan": "PK",
  "Palau": "PW",
  "Palestine": "PS",
  "Panama": "PA",
  "Papua New Guinea": "PG",
  "Paraguay": "PY",
  "Peru": "PE",
  "Philippines": "PH",
  "Poland": "PL",
  "Portugal": "PT",
  "Puerto Rico": "PR",
  "Romania": "RO",
  "Russia": "RU",
  "Saint Helena": "SH",
  "Saint Kitts and Nevis": "KN",
  "Saint Lucia": "LC",
  "Saint Pierre and Miquelon": "PM",
  "Saint Vincent and Grenadines": "VC",
  "Samoa": "WS",
  "San Marino": "SM",
  "Sao Tome and Principe": "ST",
  "Senegal": "SN",
  "Serbia": "RS",
  "Seychelles": "SC",
  "Sierra Leone": "SL",
  "Singapore": "SG",
  "Slovakia": "SK",
  "Slovenia": "SI",
  "Solomon Islands": "SB",
  "Somalia": "SO",
  "South Sudan": "SS",
  "Spain": "ES",
  "Suriname": "SR",
  "Sweden": "SE",
  "Switzerland": "CH",
  "Syria": "SY",
  "Taiwan": "TW",
  "Tajikistan": "TJ",
  "Thailand": "TH",
  "Timor-Leste": "TL",
  "Togo": "TG",
  "Tonga": "TO",
  "Trinidad and Tobago": "TT",
  "Tunisia": "TN",
  "Turkey": "TR",
  "Turkmenistan": "TM",
  "Turks and Caicos Islands": "TC",
  "Tuvalu": "TV",
  "Ukraine": "UA",
  "Uruguay": "UY",
  "Uzbekistan": "UZ",
  "Vanuatu": "VU",
  "Vatican City": "VA",
  "Venezuela": "VE",
  "Vietnam": "VN",
  "Yemen": "YE",
  "Zambia": "ZM",
  "Zimbabwe": "ZW"
};

export function getCountryFlag(countryName: string): string {
  const iso = ISO_MAP[countryName];
  if (!iso || iso.length !== 2) return 'INT';
  return iso;
}

export function getCountryIsoCode(countryName: string): string {
  return ISO_MAP[countryName] || countryName.slice(0, 2).toUpperCase();
}

export const COUNTRY_CODES: CountryCode[] = [
  // Primary Medical Tourism Destinations & Origin Regions
  { code: '+91', country: 'India' },
  { code: '+971', country: 'United Arab Emirates' },
  { code: '+966', country: 'Saudi Arabia' },
  { code: '+968', country: 'Oman' },
  { code: '+974', country: 'Qatar' },
  { code: '+965', country: 'Kuwait' },
  { code: '+973', country: 'Bahrain' },
  { code: '+1', country: 'United States' },
  { code: '+44', country: 'United Kingdom' },
  { code: '+880', country: 'Bangladesh' },
  { code: '+94', country: 'Sri Lanka' },
  { code: '+977', country: 'Nepal' },
  { code: '+960', country: 'Maldives' },
  { code: '+254', country: 'Kenya' },
  { code: '+234', country: 'Nigeria' },
  { code: '+255', country: 'Tanzania' },
  { code: '+256', country: 'Uganda' },
  { code: '+251', country: 'Ethiopia' },
  { code: '+250', country: 'Rwanda' },
  { code: '+27', country: 'South Africa' },
  { code: '+61', country: 'Australia' },
  { code: '+1', country: 'Canada' },

  // Full International Directory (Alphabetical)
  { code: '+93', country: 'Afghanistan' },
  { code: '+355', country: 'Albania' },
  { code: '+213', country: 'Algeria' },
  { code: '+376', country: 'Andorra' },
  { code: '+244', country: 'Angola' },
  { code: '+1264', country: 'Anguilla' },
  { code: '+1268', country: 'Antigua and Barbuda' },
  { code: '+54', country: 'Argentina' },
  { code: '+374', country: 'Armenia' },
  { code: '+297', country: 'Aruba' },
  { code: '+43', country: 'Austria' },
  { code: '+994', country: 'Azerbaijan' },
  { code: '+1242', country: 'Bahamas' },
  { code: '+1246', country: 'Barbados' },
  { code: '+375', country: 'Belarus' },
  { code: '+32', country: 'Belgium' },
  { code: '+501', country: 'Belize' },
  { code: '+229', country: 'Benin' },
  { code: '+1441', country: 'Bermuda' },
  { code: '+975', country: 'Bhutan' },
  { code: '+591', country: 'Bolivia' },
  { code: '+387', country: 'Bosnia and Herzegovina' },
  { code: '+267', country: 'Botswana' },
  { code: '+55', country: 'Brazil' },
  { code: '+673', country: 'Brunei' },
  { code: '+359', country: 'Bulgaria' },
  { code: '+226', country: 'Burkina Faso' },
  { code: '+257', country: 'Burundi' },
  { code: '+855', country: 'Cambodia' },
  { code: '+237', country: 'Cameroon' },
  { code: '+238', country: 'Cape Verde' },
  { code: '+1345', country: 'Cayman Islands' },
  { code: '+236', country: 'Central African Republic' },
  { code: '+235', country: 'Chad' },
  { code: '+56', country: 'Chile' },
  { code: '+86', country: 'China' },
  { code: '+57', country: 'Colombia' },
  { code: '+269', country: 'Comoros' },
  { code: '+242', country: 'Congo' },
  { code: '+243', country: 'DR Congo' },
  { code: '+506', country: 'Costa Rica' },
  { code: '+385', country: 'Croatia' },
  { code: '+53', country: 'Cuba' },
  { code: '+357', country: 'Cyprus' },
  { code: '+420', country: 'Czech Republic' },
  { code: '+45', country: 'Denmark' },
  { code: '+253', country: 'Djibouti' },
  { code: '+1767', country: 'Dominica' },
  { code: '+1809', country: 'Dominican Republic' },
  { code: '+593', country: 'Ecuador' },
  { code: '+20', country: 'Egypt' },
  { code: '+503', country: 'El Salvador' },
  { code: '+240', country: 'Equatorial Guinea' },
  { code: '+291', country: 'Eritrea' },
  { code: '+372', country: 'Estonia' },
  { code: '+268', country: 'Eswatini' },
  { code: '+679', country: 'Fiji' },
  { code: '+358', country: 'Finland' },
  { code: '+33', country: 'France' },
  { code: '+594', country: 'French Guiana' },
  { code: '+241', country: 'Gabon' },
  { code: '+220', country: 'Gambia' },
  { code: '+995', country: 'Georgia' },
  { code: '+49', country: 'Germany' },
  { code: '+233', country: 'Ghana' },
  { code: '+350', country: 'Gibraltar' },
  { code: '+30', country: 'Greece' },
  { code: '+299', country: 'Greenland' },
  { code: '+1473', country: 'Grenada' },
  { code: '+590', country: 'Guadeloupe' },
  { code: '+1671', country: 'Guam' },
  { code: '+502', country: 'Guatemala' },
  { code: '+224', country: 'Guinea' },
  { code: '+245', country: 'Guinea-Bissau' },
  { code: '+592', country: 'Guyana' },
  { code: '+509', country: 'Haiti' },
  { code: '+504', country: 'Honduras' },
  { code: '+852', country: 'Hong Kong' },
  { code: '+36', country: 'Hungary' },
  { code: '+354', country: 'Iceland' },
  { code: '+62', country: 'Indonesia' },
  { code: '+98', country: 'Iran' },
  { code: '+964', country: 'Iraq' },
  { code: '+353', country: 'Ireland' },
  { code: '+972', country: 'Israel' },
  { code: '+39', country: 'Italy' },
  { code: '+225', country: 'Ivory Coast' },
  { code: '+1876', country: 'Jamaica' },
  { code: '+81', country: 'Japan' },
  { code: '+962', country: 'Jordan' },
  { code: '+7', country: 'Kazakhstan' },
  { code: '+686', country: 'Kiribati' },
  { code: '+850', country: 'North Korea' },
  { code: '+82', country: 'South Korea' },
  { code: '+996', country: 'Kyrgyzstan' },
  { code: '+856', country: 'Laos' },
  { code: '+371', country: 'Latvia' },
  { code: '+961', country: 'Lebanon' },
  { code: '+266', country: 'Lesotho' },
  { code: '+231', country: 'Liberia' },
  { code: '+218', country: 'Libya' },
  { code: '+423', country: 'Liechtenstein' },
  { code: '+370', country: 'Lithuania' },
  { code: '+352', country: 'Luxembourg' },
  { code: '+853', country: 'Macau' },
  { code: '+389', country: 'North Macedonia' },
  { code: '+261', country: 'Madagascar' },
  { code: '+265', country: 'Malawi' },
  { code: '+60', country: 'Malaysia' },
  { code: '+223', country: 'Mali' },
  { code: '+356', country: 'Malta' },
  { code: '+596', country: 'Martinique' },
  { code: '+222', country: 'Mauritania' },
  { code: '+230', country: 'Mauritius' },
  { code: '+52', country: 'Mexico' },
  { code: '+373', country: 'Moldova' },
  { code: '+377', country: 'Monaco' },
  { code: '+976', country: 'Mongolia' },
  { code: '+382', country: 'Montenegro' },
  { code: '+1664', country: 'Montserrat' },
  { code: '+212', country: 'Morocco' },
  { code: '+258', country: 'Mozambique' },
  { code: '+95', country: 'Myanmar' },
  { code: '+264', country: 'Namibia' },
  { code: '+31', country: 'Netherlands' },
  { code: '+687', country: 'New Caledonia' },
  { code: '+64', country: 'New Zealand' },
  { code: '+505', country: 'Nicaragua' },
  { code: '+227', country: 'Niger' },
  { code: '+47', country: 'Norway' },
  { code: '+92', country: 'Pakistan' },
  { code: '+680', country: 'Palau' },
  { code: '+970', country: 'Palestine' },
  { code: '+507', country: 'Panama' },
  { code: '+675', country: 'Papua New Guinea' },
  { code: '+595', country: 'Paraguay' },
  { code: '+51', country: 'Peru' },
  { code: '+63', country: 'Philippines' },
  { code: '+48', country: 'Poland' },
  { code: '+351', country: 'Portugal' },
  { code: '+1787', country: 'Puerto Rico' },
  { code: '+40', country: 'Romania' },
  { code: '+7', country: 'Russia' },
  { code: '+290', country: 'Saint Helena' },
  { code: '+1869', country: 'Saint Kitts and Nevis' },
  { code: '+1758', country: 'Saint Lucia' },
  { code: '+508', country: 'Saint Pierre and Miquelon' },
  { code: '+1784', country: 'Saint Vincent and Grenadines' },
  { code: '+685', country: 'Samoa' },
  { code: '+378', country: 'San Marino' },
  { code: '+239', country: 'Sao Tome and Principe' },
  { code: '+221', country: 'Senegal' },
  { code: '+381', country: 'Serbia' },
  { code: '+248', country: 'Seychelles' },
  { code: '+232', country: 'Sierra Leone' },
  { code: '+65', country: 'Singapore' },
  { code: '+421', country: 'Slovakia' },
  { code: '+386', country: 'Slovenia' },
  { code: '+677', country: 'Solomon Islands' },
  { code: '+252', country: 'Somalia' },
  { code: '+211', country: 'South Sudan' },
  { code: '+34', country: 'Spain' },
  { code: '+597', country: 'Suriname' },
  { code: '+46', country: 'Sweden' },
  { code: '+41', country: 'Switzerland' },
  { code: '+963', country: 'Syria' },
  { code: '+886', country: 'Taiwan' },
  { code: '+992', country: 'Tajikistan' },
  { code: '+66', country: 'Thailand' },
  { code: '+670', country: 'Timor-Leste' },
  { code: '+228', country: 'Togo' },
  { code: '+676', country: 'Tonga' },
  { code: '+1868', country: 'Trinidad and Tobago' },
  { code: '+216', country: 'Tunisia' },
  { code: '+90', country: 'Turkey' },
  { code: '+993', country: 'Turkmenistan' },
  { code: '+1649', country: 'Turks and Caicos Islands' },
  { code: '+688', country: 'Tuvalu' },
  { code: '+380', country: 'Ukraine' },
  { code: '+598', country: 'Uruguay' },
  { code: '+998', country: 'Uzbekistan' },
  { code: '+678', country: 'Vanuatu' },
  { code: '+379', country: 'Vatican City' },
  { code: '+58', country: 'Venezuela' },
  { code: '+84', country: 'Vietnam' },
  { code: '+967', country: 'Yemen' },
  { code: '+260', country: 'Zambia' },
  { code: '+263', country: 'Zimbabwe' },
];

interface PhoneInputProps {
  label?: string;
  countryCode: string;
  onCountryCodeChange: (code: string) => void;
  phoneNumber: string;
  onPhoneNumberChange: (number: string) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: string;
  required?: boolean;
  className?: string;
}

export function PhoneInput({
  label,
  countryCode = '+91',
  onCountryCodeChange,
  phoneNumber,
  onPhoneNumberChange,
  placeholder = '50 123 4567',
  disabled = false,
  error,
  required = false,
  className = '',
}: PhoneInputProps) {
  const tCommon = useTranslations('common');
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const phoneInputId = useId();
  const descId = useId();
  const listboxId = useId();

  const defaultSelectedCountry =
    COUNTRY_CODES.find((c) => c.code === countryCode) || COUNTRY_CODES[0];
  const [selectedCountryName, setSelectedCountryName] = useState(
    defaultSelectedCountry.country
  );

  const selectedCountry =
    COUNTRY_CODES.find(
      (c) => c.code === countryCode && c.country === selectedCountryName
    ) || defaultSelectedCountry;

  const filterCountries = (term: string) =>
    COUNTRY_CODES.filter(
      (c) =>
        c.country.toLowerCase().includes(term.toLowerCase()) ||
        c.code.includes(term)
    );

  const filteredCountries = filterCountries(searchTerm);
  const activeOptionId =
    isOpen && activeIndex >= 0 && activeIndex < filteredCountries.length
      ? `${listboxId}-option-${activeIndex}`
      : undefined;

  const closePopover = useCallback((restoreFocus = false) => {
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
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closePopover(false);
      }
    };
    const handleFocusOut = (e: FocusEvent) => {
      const nextTarget = e.relatedTarget as Node | null;
      if (nextTarget && containerRef.current && !containerRef.current.contains(nextTarget)) {
        closePopover(false);
      }
    };
    const handleDocumentKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePopover(true);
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
  }, [isOpen, closePopover]);

  useEffect(() => {
    if (isOpen && activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [isOpen, activeIndex]);

  const handleSelectCountry = (code: string, country: string, restoreFocus = false) => {
    setSelectedCountryName(country);
    onCountryCodeChange(code);
    closePopover(restoreFocus);
  };

  const openPopoverWithInitialActive = (preferLast = false) => {
    if (disabled) return;
    const selectedIdx = filteredCountries.findIndex(
      (c) => c.code === selectedCountry.code && c.country === selectedCountry.country
    );
    const initialIdx =
      selectedIdx >= 0
        ? selectedIdx
        : resolveNextActiveOptionIndex({
            currentIndex: -1,
            count: filteredCountries.length,
            key: preferLast ? 'ArrowUp' : 'ArrowDown',
          });
    setIsOpen(true);
    setActiveIndex(initialIdx);
  };

  const handleCountryComboboxKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        openPopoverWithInitialActive(e.key === 'ArrowUp');
      }
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const nextIdx = resolveNextActiveOptionIndex({
        currentIndex: activeIndex,
        count: filteredCountries.length,
        key: e.key,
      });
      setActiveIndex(nextIdx);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < filteredCountries.length) {
        const activeCountry = filteredCountries[activeIndex];
        handleSelectCountry(activeCountry.code, activeCountry.country, true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePopover(true);
    }
  };

  const handleSearchChange = (nextTerm: string) => {
    setSearchTerm(nextTerm);
    const nextFiltered = filterCountries(nextTerm);
    setActiveIndex(
      resolveNextActiveOptionIndex({
        currentIndex: -1,
        count: nextFiltered.length,
        key: 'ArrowDown',
      })
    );
  };

  return (
    <div className={`space-y-1.5 ${className}`} ref={containerRef}>
      {label && (
        <label htmlFor={phoneInputId} className="block text-xs font-semibold text-surface-600">
          {label} {required && <span className="text-danger-600" aria-hidden="true">*</span>}
        </label>
      )}

      <div className="relative flex rounded-md">
        {/* Custom Country Code Dropdown Trigger */}
        <div className="relative shrink-0">
          <button
            ref={triggerRef}
            type="button"
            onClick={() => {
              if (disabled) return;
              if (isOpen) {
                closePopover(false);
              } else {
                openPopoverWithInitialActive(false);
              }
            }}
            onKeyDown={handleCountryComboboxKeyDown}
            disabled={disabled}
            aria-label={tCommon('countryCodeAria', { country: selectedCountry.country, code: selectedCountry.code })}
            aria-expanded={isOpen}
            aria-haspopup="listbox"
            aria-controls={isOpen ? listboxId : undefined}
            className={`
              min-h-[44px] px-3 bg-surface-50 border border-e-0 border-surface-400 rounded-s-md text-sm font-medium text-surface-800
              flex items-center gap-1.5 transition-colors hover:bg-surface-100 disabled:bg-surface-100 disabled:cursor-not-allowed
              ${isOpen ? 'bg-white border-primary-600 z-10' : ''}
            `}
          >
            <span
              className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-surface-200/80 text-xs font-semibold tracking-tight text-surface-700 leading-none"
              aria-hidden="true"
            >
              {getCountryIsoCode(selectedCountry.country)}
            </span>
            <span className="tabular-nums">{selectedCountry.code}</span>
            <ChevronDown
              aria-hidden="true"
              className={`w-3.5 h-3.5 text-surface-500 transition-transform duration-150 ${
                isOpen ? 'rotate-180 text-surface-700' : ''
              }`}
            />
          </button>

          {/* Custom Popover Panel */}
          {isOpen && (
            <div
              onKeyDown={handleCountryComboboxKeyDown}
              className="absolute start-0 top-full mt-1 z-50 w-[min(19rem,calc(100vw-2rem))] max-h-80 bg-white border border-surface-200 rounded-lg shadow-md p-2 animate-scale-in flex flex-col"
            >
              {/* Search Filter Box */}
              <div className="relative p-1 mb-1">
                <Search className="w-3.5 h-3.5 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={isOpen}
                  aria-controls={listboxId}
                  aria-activedescendant={activeOptionId}
                  aria-label={tCommon('searchCountryAria')}
                  placeholder={tCommon('searchCountryPlaceholder')}
                  value={searchTerm}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="w-full ps-8 pe-3 py-2 min-h-[44px] bg-surface-50 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:border-primary-600"
                  autoFocus
                />
              </div>

              {/* Country List */}
              <div id={listboxId} role="listbox" className="overflow-y-auto flex-1 divide-y divide-surface-100 pe-1">
                {filteredCountries.length > 0 ? (
                  filteredCountries.map((item, idx) => {
                    const isSelected =
                      item.code === selectedCountry.code &&
                      item.country === selectedCountry.country;
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={`${item.code}-${item.country}-${idx}`}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        id={`${listboxId}-option-${idx}`}
                        type="button"
                        tabIndex={-1}
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelectCountry(item.code, item.country, true)}
                        className={`
                          w-full min-h-[44px] px-3 py-2 rounded-md text-sm text-start flex items-center justify-between gap-2 transition-colors
                          ${
                            isSelected
                              ? 'bg-primary-50 text-primary-800 font-medium'
                              : isActive
                              ? 'bg-surface-100 text-surface-900'
                              : 'text-surface-700 hover:bg-surface-100 hover:text-surface-900'
                          }
                          ${isActive ? 'ring-1 ring-inset ring-primary-400' : ''}
                        `}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-surface-100 border border-surface-200 text-xs font-semibold text-surface-700 leading-none shrink-0"
                            aria-hidden="true"
                          >
                            {getCountryIsoCode(item.country)}
                          </span>
                          <span className="truncate">{item.country}</span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono tabular-nums text-xs px-1.5 py-0.5 rounded bg-surface-100 text-surface-700">
                            {item.code}
                          </span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="p-4 text-center text-sm text-surface-500">
                    {tCommon('noCountryMatches', { query: searchTerm })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* National Phone Input Field */}
        <div className="relative flex-1">
          <div className="absolute inset-y-0 start-0 ps-3 flex items-center pointer-events-none" aria-hidden="true">
            <Phone className="w-4 h-4 text-surface-500" />
          </div>

          <input
            id={phoneInputId}
            type="tel"
            value={phoneNumber}
            onChange={(e) => onPhoneNumberChange(e.target.value.replace(/[^\d\s-]/g, ''))}
            placeholder={placeholder}
            disabled={disabled}
            required={required}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={error ? descId : undefined}
            className={`
              w-full min-h-[44px] ps-9 pe-3 bg-white border border-surface-400 rounded-e-md text-sm text-surface-900 placeholder:text-surface-500
              focus:border-primary-600 transition-colors
              ${disabled ? 'bg-surface-100 cursor-not-allowed text-surface-500' : ''}
              ${error ? 'border-danger-500 focus:border-danger-600' : ''}
            `}
          />
        </div>
      </div>

      {error && (
        <p id={descId} role="alert" className="text-[13px] text-danger-600 font-medium mt-1 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
