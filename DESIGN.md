---
name: Afzal Healthcare · MediRoute India
description: Clinical-teal institutional medical travel workspace for patients, hospitals, doctors, coordinators, and hospitality partners.
colors:
  clinical-teal: "#146c62"
  clinical-teal-hover: "#115750"
  clinical-teal-tint: "#f2fbf9"
  clinical-teal-border: "#b6e4dd"
  slate-canvas: "#f8fafc"
  slate-well: "#f1f5f9"
  slate-hairline: "#e2e8f0"
  slate-field-border: "#8492a6"
  slate-muted: "#526075"
  slate-body: "#334155"
  slate-ink: "#0f172a"
  surface-white: "#ffffff"
  danger-ink: "#991b1b"
  danger-fill: "#dc2626"
  danger-tint: "#fef2f2"
  warning-ink: "#92400e"
  warning-tint: "#fffbeb"
  success-ink: "#166534"
  success-tint: "#f0fdf4"
typography:
  hero:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  hero-mobile:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  display:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  section:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.015em"
  title:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  body-lg:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.625
  subtitle:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.35
  meta:
    fontFamily: "\"Plus Jakarta Sans\", \"Noto Sans\", ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0.05em"
rounded:
  control: "6px"
  container: "8px"
  pill: "9999px"
spacing:
  cell: "16px"
  panel: "20px"
  panel-lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.clinical-teal}"
    textColor: "{colors.surface-white}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.clinical-teal-hover}"
    textColor: "{colors.surface-white}"
    rounded: "{rounded.control}"
  button-secondary:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.slate-body}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  card-surface:
    backgroundColor: "{colors.surface-white}"
    rounded: "{rounded.container}"
    padding: "20px"
  input-field:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.slate-ink}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
    height: "44px"
---

# Design System: Afzal Healthcare · MediRoute India

## Overview

**Creative North Star: "The Clinical Ledger & Concierge Desk"**

Afzal Healthcare's portal interfaces are designed for high-trust operational clarity during international medical travel coordination. Pages prioritize crisp scannable hierarchy, daytime legibility on cool slate fields (`surface-50`) and pure white card sheets, and quiet restraint rather than decorative marketing flair. Dense operational states—statutory 24-hour Bureau of Immigration deadlines, multi-currency financial ledgers, and arrival queues—rely on semantic color discipline and hairline grids rather than oversized drop shadows or stacked alert banners.

**Key Characteristics:**
- Hairline-divided white sheets (`border-surface-200`, `8px` radius) resting calmly over a low-glare slate ground (`#f8fafc`).
- Restrained clinical-teal (`#146c62`) reserved exclusively for primary actions, active navigation states, and key focus indicators.
- Monospace tabular numerals (`tabular-nums`) for booking codes, passport masks, SLA hour countdowns, and multi-currency USD/INR figures.
- Accessible minimum `44px` interactive height across buttons, form fields, filter tabs, and action links.

## Colors

The palette pairs one restrained clinical-teal primary family with a cool-slate neutral ramp and semantic status tints strictly limited to genuine operational meaning.

### Primary
- **Clinical Teal** (`#146c62` / `primary-600`): Primary action buttons, selected filter pills, active link affordances, and focus outlines. Darkens to Deep Clinical Teal (`#115750` / `primary-700`) on hover and links; Soft Clinical Tint (`#f2fbf9` / `primary-50`) highlights active queue selections and section icon badges.

### Neutral
- **Cool Slate Canvas & Surfaces** (`#f8fafc` ground, `#ffffff` containers, `#f1f5f9` subdued wells): Establishes clear daytime hierarchy without harsh stark contrast. Hairline borders use Slate Hairline (`#e2e8f0`) on containers/dividers and Slate Field Border (`#8492a6`) on interactive inputs for crisp form affordance. Typography steps down from `#0f172a` (primary headings and data) to `#334155` (body copy) and `#526075` (metadata labels).

### Named Rules
**The Semantic Restraint Rule.** Danger (`#dc2626` / `#fef2f2`), warning (`#92400e` / `#fffbeb`), and success (`#166534` / `#f0fdf4`) tones belong strictly to live compliance states, SLA countdowns, and destructive confirmation controls—never to passive decoration.

## Typography

**Display Font:** Plus Jakarta Sans (with Cyrillic, Arabic, and Bengali fallbacks)
**Body Font:** Plus Jakarta Sans (`ui-sans-serif`, `system-ui`, fallback)
**Label/Mono Font:** `ui-monospace`, Cascadia Code, Source Code Pro, Menlo, Consolas

**Character:** Clean geometric sans-serif headings weighted at medium-to-semibold (`500`–`600`) preserve authoritative medical legibility across English, Uzbek Latin, and Russian Cyrillic scripts without heavy display weights.

### Hierarchy
- **Display** (`700`, `1.75rem`–`2rem` / `28px`–`32px`, `line-height: 1.15`, `-0.025em` tracking): Entity and case detail `h1` titles, `PageHeader` titles (`24px`–`28px` bold), and primary KPI figures (`24px`–`30px` bold `tabular-nums`).
- **Headline** (`600`, `1.125rem`–`1.25rem` / `18px`–`20px`, `-0.015em` to `-0.02em` tracking): Section and card panel `h2` headings inside workspaces, treatment plans, and command panels.
- **Title** (`600`, `0.9375rem`–`1rem` / `15px`–`16px`, `line-height: 1.4`): Item `h3` titles, patient names inside queues, quote titles, and companion panel headers.
- **Body** (`400`, `0.875rem` / `14px`, `line-height: 1.5`): Standard UI copy, concierge notes, descriptions, and table cells; secondary subtitles step down to `0.8125rem` (`13px`) in `text-surface-500`.
- **Form Label** (`600`, `0.75rem` / `12px`, `line-height: 1.35`, `text-surface-600`): Field labels above `Input`, `Select`, and `textarea` controls (`text-danger-700` for escalation alerts).
- **Meta / Data Label** (`600`, `0.75rem` / `12px`, `uppercase`, `0.05em` tracking, `text-surface-500`): Key-value `<dt>` metadata labels, KPI labels, table column headers, and mobile `::before` labels.

### Named Rules
**The Tabular Ledger Rule.** Financial totals, SLA countdown hours, booking IDs, and date windows must apply `tabular-nums` (and `font-mono` for reference IDs) so vertical columns align cleanly under rapid desk scanning.

## Layout

Portals share `PortalShell`, constraining operational views inside a centered `max-w-7xl` work region with a persistent desktop sidebar navigation drawer and responsive mobile sheet. Split operational workbenches pair a `7/12` or `8/12` primary queue or structured form column on the left with a `5/12` or `4/12` sticky companion inspector (`GuestStayPassCard`, `ReadinessChecklistCard`, or `HotelDirectoryPreviewCard`) on the right. Multi-cell shift and financial strips use CSS grid `gap-px` over `bg-surface-200` with white cells rather than directional `divide-x`/`divide-y` classes so `1`-column, `2`-column, and `4`-column breakpoint transitions maintain even 1px hairlines.

## Elevation & Depth

Surfaces rely primarily on background value contrast (`#ffffff` over `#f8fafc`) and `1px` hairline borders (`#e2e8f0`) rather than layered drop shadows. Elevation shadows stay subdued and functional.

### Shadow Vocabulary
- **Subtle Sheet** (`--shadow-2xs: 0 1px 1px rgba(15, 23, 42, 0.03)`): Resting card containers and primary buttons.
- **Interactive Control** (`--shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.04)`): Active pill controls and compact popovers.
- **Surface Lift / Modal** (`--shadow-sm` / `--shadow-md`): Select dropdowns, date pickers, and native confirmation dialogs.

### Named Rules
**The Hairline-First Rule.** Separate adjacent panels, table rows, and summary metrics with `1px` borders or `1px` grid gaps (`gap-px bg-surface-200`) rather than floating nested cards with shadows.

## Shapes

The architectural system uses disciplined geometric radii: `8px` (`rounded-lg`) on cards, tables, metric strips, and modal panels, and `6px` (`rounded-md`) on interactive buttons, inputs, select fields, nav items, and status badges. Pills (`rounded-full`) are reserved solely for compact live notification counters or dot indicators inside badges/tabs.

## Components

### Buttons
Minimal institutional triggers with balanced vertical centering and focus visibility.
- **Shape:** Subtle square-shoulder geometry (`6px` radius / `rounded-md`).
- **Primary:** Clinical Teal (`#146c62`) fill with crisp white text (`8px 16px` padding, `min-h-[44px]`).
- **Hover / Focus:** Transitions over `150ms` to Deep Clinical Teal (`#115750`), subtle active press (`scale(0.97)`), and `2px` primary focus outline.
- **Secondary / Ghost / Danger:** White surface with `#8492a6` hairline border (`secondary`), borderless slate hover (`ghost`), or crimson `#dc2626` fill (`danger`).

### Chips & Filter Pills
Compact semantic indicators and selectable tab switches (`44px` minimum target height when interactive).
- **Style:** `6px` rounded pills on light surface borders (`border-surface-200`) with `primary-600` fill when selected, or tinted semantic badges (`border`, `text-xs`, optional 6px dot) for FRRO SLA & booking state.

### Cards & Containers
Flat white panels engineered for quiet density and fast scanning.
- **Corner Style:** `8px` (`rounded-lg`).
- **Background:** `#ffffff`, stepping to `#f8fafc` (`surface-50`) for subtle pass headers or notice wells.
- **Shadow Strategy:** Subdued `shadow-2xs` paired with crisp `1px` `border-surface-200`.
- **Internal Padding:** `16px` (`sm`), `20px` (`md`), or `24px` (`lg`), expanding to edge-to-edge divided rows via `padding="none"`.

### Inputs & Fields
Accessible single-row inputs built for rapid data entry without clipping.
- **Style:** Pure white surface, `1px` border (`#8492a6`), `6px` radius, minimum `44px` height, `12px` semibold label (`text-surface-600`) above field.
- **Focus:** Direct border color transition to Clinical Teal (`#146c62`) with high-contrast placeholder (`#526075`).
- **Error / Disabled:** Shifts border to `#dc2626` with inline alert message, or `#f1f5f9` fill with `#526075` text when disabled.

### Navigation
Unified sidebar + top breadcrumb strip inside `PortalShell` supporting logical RTL mirroring (`ms-`, `me-`, `ps-`, `pe-`). Section headers group core desk operations cleanly while top bar surfaces currency selector, notifications, and primary creation shortcuts.

### Priority Gate Board & Guest Stay Pass
Partner Hotel front-desk workbench uniting an urgency-ordered interactive queue (overdue >24h Form 'C' alerts -> active 24h Form 'C' alerts -> pending arrivals -> in-house stays) with a sticky Guest Stay Pass displaying care coordinator `tel:`/`mailto:` links, hospitality requests, and direct FRRO registration navigation.

## Do's and Don'ts

### Do:
- **Do** meet `44px` minimum interactive target heights (`min-h-[44px]`) across buttons, links, filter tabs, and gallery actions.
- **Do** pass `dataLabel` and wrap multi-line `<TableCell>` content in a single wrapper container so container-query mobile table stacking renders cleanly under `580px`.
- **Do** use logical CSS directional properties (`start-`, `end-`, `ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`) across all portal views.
- **Do** gate irreversible or statutory transitions (hotel check-in starting the 24h BoI clock, checkout, cancellations, Form 'C' archival) behind `<ConfirmDialog>`.

### Don't:
- **Don't** mix USD commercial stay totals and INR bank settlement vouchers inside the same unlabelled summary row.
- **Don't** render vertical accent stripes down the side of rounded cards or nest bordered cards repeatedly inside list items.
- **Don't** trap long multi-section legal/operational workflows (such as FRRO Form 'C' registration) inside small modal dialogs when a dedicated `/create` route can provide clear section structure and checklists.
- **Don't** surface restricted clinical ePHI (diagnoses, treating hospital notes, direct patient contact details) in partner hotel UI payloads outside assigned Care Coordinator contacts.
