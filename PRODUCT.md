# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Partner Hotel Front-Desk Concierge & Operations Managers (`HOTEL`)**: Staff at recovery-partner hotels hosting international medical travelers near treating hospitals in India. Primary workflow prioritizes immediate arrivals, room readiness/check-in confirmation, and statutory 24-hour Bureau of Immigration (BoI / FRRO) Form 'C' arrival filings, followed by reservation management, USD-to-INR settlement reconciliation, and property listing upkeep.
- **Care Coordinators (`MANAGER`) & Specialists (`DOCTOR`) / Hospitals (`HOSPITAL`) / Patients (`PATIENT`) / Admins (`ADMIN`)**: Other role-scoped portals sharing the broader Afzal Healthcare medical travel coordination platform (Admin oversees system-wide partner onboarding and facilitation margins; Partner Hotel staff see only their own linked property).

## Product Purpose

Afzal Healthcare (MediRoute India) coordinates end-to-end international medical travel to partner hospitals and recovery hotels in India. Within the Partner Hotel Portal, hotel concierge teams confirm international recovery stays, verify arrivals and departures, submit legally mandated 24-hour BoI/FRRO Form 'C' registrations, reconcile contracted USD stay earnings against INR settlement vouchers, and keep post-operative hotel amenities and gallery media accurate.

## Positioning

Unlike generic hospitality extranets, Afzal Healthcare's Partner Hotel Portal fuses medical-recovery stay workflows (special post-op room requests, care coordinator escalation contact, duty-nurse/accessibility amenities) directly with statutory 24-hour Indian BoI/FRRO Form 'C' compliance tracking while keeping clinical ePHI strictly firewalled.

## Operating Context

- **Primary daily scene**: Busy hospital-adjacent hotel front desk handling international guest check-ins, flight delays, companion visas (Medical `MED` and Medical Attendant `MX`), and tight 24-hour statutory FRRO Form 'C' reporting windows across desktop monitors and tablets.
- **Routes in the Partner Hotel Portal**: `/hotel/dashboard` (Operations Desk), `/hotel/bookings` (Reservations & Check-In), `/hotel/form-c` and `/hotel/form-c/create` (FRRO Form 'C' Desk & Filing), `/hotel/finance` (USD Tariff Ledger & INR Vouchers), and `/hotel/property` (Property Profile, Amenities & Gallery).
- **Workflow cadence**: Check pending stay requests and today's arrivals -> check guests in -> trigger & file FRRO Form 'C' within 24 hours -> record BoI application reference -> reconcile completed stays against INR settlement vouchers.

## Capabilities and Constraints

- **Row-level hotel scoping (`resolveScopedHotelContext`)**: Authenticated `HOTEL` users access strictly their own assigned `hotelId`; cross-hotel access returns HTTP `403`.
- **Strict ePHI privacy firewall (`HOTEL_GUEST_BOOKING_INCLUDE`)**: Hotels NEVER see clinical diagnoses, medical documents, treating hospital records, patient phone/email, or other hotels' tariffs. They receive guest name, nationality, primary language, care coordinator contact details, stay dates, room category, and masked/scoped Form 'C' fields.
- **FRRO Form 'C' compliance rules**: International medical/attendant guests checked in require Form 'C' submission within 24 hours (`PENDING_SUBMISSION` -> `SUBMITTED_TO_BOI` -> `ACKNOWLEDGED`), with encrypted passport/visa numbers at rest.
- **Multi-currency accounting**: Bookings and partner nightly rates are contracted in `USD`; platform facilitation commission (`commissionPercent`) is deducted from hotel gross; settlement vouchers are tracked in `INR` with UTR references and CSV export (UTF-8 BOM).
- **Hotel self-service boundaries**: Hotels may edit their `contactPhone`, `contactEmail`, `description`, `amenities`, and safe `https://` / `/` `images`; contracted legal name, city, address, `nightlyRateUsd`, `commissionPercent`, `distanceKm`, and `starRating` remain admin-controlled.
- **Localized i18n parity**: Every UI string, toast, enum, error message, and confirmation prompt must have exact key and ICU placeholder parity across `en`, `uz`, and `ru` (`src/messages/{en,uz,ru}/*.json`).
- **Existing visual system**: Restrained clinical-teal and cool-slate Afzal Healthcare institutional tokens (`--font-sans` Plus Jakarta Sans stack, `primary-*`, `surface-*`, `success-*`, `warning-*`, `danger-*`, `info-*`) across sibling portals; user confirmed refreshing the Partner Hotel Portal inside this established visual system rather than replacing the whole brand visual world.

## Brand Commitments

- Brand name: **Afzal Healthcare** (`public/assets/logo.png`).
- User-confirmed scope for the current redesign: All screens of the Partner Hotel staff portal (`/hotel/dashboard`, `/hotel/bookings`, `/hotel/form-c`, `/hotel/form-c/create`, `/hotel/finance`, `/hotel/property`, and `HotelLayout`).
- Maintain existing tested API contracts (`/api/v1/hotel/*`), RBAC/ePHI boundaries, `<ConfirmDialog>` safety gates for check-in/Form 'C' legal actions, and `en`/`uz`/`ru` i18n parity.

## Evidence on Hand

- Live Prisma + Next.js 16 App Router implementation (`src/app/(hotel)/hotel/*` and `src/app/api/v1/hotel/*`), verified by existing test suites (`hotel-portal.test.ts`, `hotel-privacy-and-scoping.test.ts`, `i18n-multilanguage.test.ts`).
- Confirmed incumbent brand asset: `public/assets/logo.png`.
- Existing hospitality & accessibility amenity taxonomy in `src/messages/{en,uz,ru}/portals.json` (`portals.hotel.property.presetAmenities`) and `src/lib/validation/hotel-form.ts`.

## Product Principles

1. **Front-desk action before summary metrics**: Urgent arrivals requiring confirmation/check-in and 24-hour Form 'C' statutory deadlines always outrank passive counts or secondary reference links.
2. **Respect the ePHI firewall without leaving the concierge stranded**: Surface care coordinator contact details, language preferences, and special stay requests clearly so front-desk staff coordinate smoothly without clinical exposure.
3. **One task, spacious structure**: Replace cramped multi-line cells, inline warning paragraphs jammed next to filters, raw URL textareas, and tight creation modals with clear single-purpose views, dedicated `/create` pages, and scannable tables.
4. **Separate currencies and settlement stages cleanly**: Keep USD stay earnings distinct from INR disbursed settlement vouchers to prevent financial confusion.

## Accessibility & Inclusion

- Minimum `44px` (`min-h-11`) interactive touch targets across controls, buttons, tabs, and action links.
- RTL-safe logical spacing and alignment utilities (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`, `text-end`, `rtl-flip`).
- Full keyboard accessibility, explicit form `<label>` associations, `aria-pressed` states, visible focus rings, tabular numerals (`tabular-nums`) for dates, currencies, bookings, and Form 'C' countdown timers, and WCAG AA contrast (`>= 4.5:1`).
