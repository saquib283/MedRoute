---
version: 1
slug: "src-app-hotel-hotel-dashboard-page-tsx"
primary_target: "src/app/(hotel)/hotel/dashboard/page.tsx"
related_targets: ["src/app/(hotel)/hotel/layout.tsx","src/app/(hotel)/hotel/bookings/page.tsx","src/app/(hotel)/hotel/form-c/page.tsx","src/app/(hotel)/hotel/form-c/create/page.tsx","src/app/(hotel)/hotel/finance/page.tsx","src/app/(hotel)/hotel/property/page.tsx"]
---

# Surface Brief: Partner Hotel Staff Portal

- **Scope:** Partner Hotel Portal (`/hotel/dashboard`, `/hotel/bookings`, `/hotel/form-c`, `/hotel/form-c/create`, `/hotel/finance`, `/hotel/property`, `HotelLayout`)
- **Mode:** Operate (code-led)
- **Audience & Job:** Hotel front-desk concierge & operations managers confirming recovery stays, verifying guest arrivals, filing 24h Indian BoI/FRRO Form 'C' registrations, reconciling USD-to-INR payouts, and managing property media without exposure to clinical ePHI.
- **Core Constraints:** Keep row-level `hotelId` scoping, ePHI firewall (`HOTEL_GUEST_BOOKING_INCLUDE`), `<ConfirmDialog>` safety gates, Afzal Healthcare teal-slate institutional palette (`primary-600`, `surface-*`), Plus Jakarta Sans stack, `>= 44px` touch targets, and strict `en`/`uz`/`ru` i18n parity.
- **Chosen Direction & Memorable Moment:** Priority Gate Board + Stay Pass Desk — overdue/impending Form 'C' deadlines and today's arrivals rank dynamically by urgency beside a scannable selected-guest & coordinator pass, paired with spacious tabbed tables, dedicated `/hotel/form-c/create`, separated USD vs INR ledgers, and visual gallery + card preview on `/hotel/property`.

## Direction contract

THESIS: Replaces cluttered KPI grids, modal-trapped Form 'C' intake, and cramped multi-line cards with a live urgency-ordered front-desk dispatch board paired side-by-side with a scannable Guest Stay Pass.

OWN-WORLD: Restrained Afzal Healthcare clinical-teal (`primary-600`) on low-glare slate surfaces (`surface-50`/`white`), hairline borders, semantic deadline states (`danger`/`warning`/`success`), tabular numerals, and Plus Jakarta Sans — calm daylight clarity built for busy reception counters.

STORY: Staff immediately see overdue 24h Form 'C' filings and today's check-ins first, inspect coordinator contacts and dietary/wheelchair notes in one click without hunting across screens, and file Form 'C' or check in guests cleanly.

FIRST VIEWPORT: Top hotel title + three compact inline shift counters (`Form 'C' Open`, `Arrivals & Pending`, `In-House`) above a 12-column split: left `7/12` urgency-sorted Dispatch Gate Board (selectable rows, countdown badges, single primary action), right `5/12` sticky Guest Stay Pass card with booking code, stay dates, care coordinator contact, and direct Form 'C' trigger.

FORM: Priority Gate Board + Stay Pass Desk (ranked 6th of 7 structural candidates, raised by Challenger #4 `vernacular-ephemera-boarding-pass-and-gate-board`), seed:0aa0667a4637ddbe.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
