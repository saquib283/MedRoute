# UI/UX Declutter, Confirmation Gates & Typography Modernization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Elevate MedRoute's usability across all 6 portals from `22/40` to `35+/40` by enforcing a clean Operate+Read typography scale (`14px–16px` readable floor, zero `font-extrabold`), adding `<ConfirmDialog>` safety gates and unsaved-changes guards to every irreversible/financial/clinical/bulk action, eliminating duplicate routes, and decluttering monolithic screens via progressive disclosure.

**Architecture:** Start from foundational shared UI primitives (`ConfirmDialog`, `Input`, `Select`, `PhoneInput`, `Button`, `Toast`, `Modal`, `NotificationBell`, `PortalShell`, `useUnsavedChangesGuard`), then systematically wire confirmation gates across Manager/CRM/Accommodations (Task 2) and Admin/Doctor/Hospital/Hotel/Patient (Task 3), consolidate duplicate routes and bloated navigation (Task 4), apply progressive disclosure to high-density screens (`admin/analytics`, `LeadsPipelineWorkspace`, `LeadDossierWorkspace`, `patient/documents`, `manager/billing`) (Task 5), and finish with portal-wide typography cleanup and live/automated verification (Task 6).

**Tech Stack:** Next.js 16.2.9 (App Router, Turbopack, TypeScript 5), React 19.2, Tailwind CSS v4 (`@theme` tokens in `src/app/globals.css`), Lucide Icons, Jest 30, Impeccable CLI (`impeccable detect`).

**Spec:** `docs/superpowers/specs/2026-11-30-ui-ux-declutter-confirmations-typography-design.md`

## Global Constraints

- **Next.js 16 Conventions (`AGENTS.md`):** Dynamic route `params` are `Promise<{ id: string }>` (`use(params)` in client pages). Never add custom named exports to `layout.tsx`. Avoid bare `useSearchParams()` without `<Suspense>`.
- **Institutional Clinical Design System:** Preserve `rounded-lg` (`8px`) cards/modals, `rounded-md` (`6px`) controls/badges, `tabular-nums` on numbers/prices/dates, `min-h-11` (`44px`) touch targets, and `0` occurrences of `rounded-3xl`, `rounded-2xl`, `font-black`, `font-extrabold`, `backdrop-blur`, `hover:-translate-y`, or `bg-gradient-to-`.
- **Typography Floor:** Use `text-base` (`16px`) for Read-mode body prose (consents, printable VIL, legal/discharge text), `text-sm` (`14px`) for Operate-mode table cells, inputs, textareas, options, confirmation messages, and primary buttons, `text-[13px]` for compact labels/`sm` buttons, and reserve `text-xs` (`12px`) strictly for sparse metadata, timestamps, badges, and `<th>` headers.
- **No Native Browser Popups:** `0` occurrences of `window.confirm`, `window.alert`, or `window.prompt`; all confirmations use `ConfirmDialog` (`src/components/ui/ConfirmDialog.tsx`) with Cancel auto-focused.
- **React 19 Lint Rules:** Schedule initial `useEffect` async fetches via `setTimeout(..., 0)` + cleanup (`0` `eslint` errors/warnings).
- **Windows PowerShell 5.1 Chaining:** Chain commands using `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.

---

### Task 1: Typography Floor Lift, Structured `ConfirmDialog`, Keyboard Comboboxes & `useUnsavedChangesGuard`

**Files:**
- Create: `src/lib/hooks/useUnsavedChangesGuard.ts`
- Modify: `src/app/globals.css`
- Modify: `src/components/ui/ConfirmDialog.tsx`
- Modify: `src/components/ui/Input.tsx`
- Modify: `src/components/ui/Select.tsx`
- Modify: `src/components/ui/PhoneInput.tsx`
- Modify: `src/components/ui/DatePicker.tsx`
- Modify: `src/components/ui/Button.tsx`
- Modify: `src/components/ui/Modal.tsx`
- Modify: `src/components/ui/Toast.tsx`
- Modify: `src/components/ui/PriceTag.tsx`
- Modify: `src/components/notifications/NotificationBell.tsx`
- Modify: `src/components/PortalShell.tsx`
- Modify: `src/app/(auth)/login/page.tsx`
- Test: `src/lib/__tests__/ui-primitives-and-guards.test.ts`

**Interfaces:**
- Produces:
  - `ConfirmDialog` optional `details?: Array<{ label: string; value: string }>` prop (rendering a clean key-value consequence summary box above the buttons in `text-sm`).
  - `useUnsavedChangesGuard(isDirty: boolean, message?: string): void` registering/cleaning up `window.addEventListener('beforeunload', ...)`.

- [ ] **Step 1: Write unit tests** (`src/lib/__tests__/ui-primitives-and-guards.test.ts`) verifying `useUnsavedChangesGuard` behavior, `Select` keyboard navigation index helper (`resolveNextActiveOptionIndex`), and zero `font-extrabold` tokens in `src/components/ui/`.
- [ ] **Step 2: Run test to verify RED failure** (`npx jest src/lib/__tests__/ui-primitives-and-guards.test.ts`).
- [ ] **Step 3: Implement typography lift, keyboard ARIA comboboxes, `details` prop on `ConfirmDialog`, `useUnsavedChangesGuard`, and env-gate `/login` demo credentials (`NODE_ENV !== 'production' || NEXT_PUBLIC_ENABLE_DEMO_ACCOUNTS === 'true'`)**.
- [ ] **Step 4: Verify** (`npx jest src/lib/__tests__/ui-primitives-and-guards.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run lint`).
- [ ] **Step 5: Commit** (`feat(ui-core): lift typography readability floor, add structured ConfirmDialog details, keyboard comboboxes, and unsaved guard`).

---

### Task 2: Mandatory Confirmation Gates — Coordinator, CRM, Pathway & Partner Accommodations

**Files:**
- Modify: `src/components/clinical/CaseCommandWorkspace.tsx`
- Modify: `src/components/clinical/CaseDocumentsManagerPanel.tsx`
- Modify: `src/components/clinical/PathwayBuilderEditor.tsx`
- Modify: `src/components/clinical/VisaAndTravelConciergeCard.tsx`
- Modify: `src/components/crm/LeadsPipelineWorkspace.tsx`
- Modify: `src/components/crm/LeadDossierWorkspace.tsx`
- Modify: `src/components/accommodations/PartnerAccommodationsWorkspace.tsx`
- Modify: `src/app/(manager)/manager/billing/page.tsx`
- Modify: `src/app/(manager)/manager/appointments/page.tsx`
- Modify: `src/app/(manager)/manager/cases/page.tsx`

**Interfaces:**
- Consumes: `ConfirmDialog` (`details` prop) and `useUnsavedChangesGuard` from Task 1.

- [ ] **Step 1: Wire `<ConfirmDialog>` + `details` consequence summaries on all unconfirmed Coordinator/CRM/Accommodation high-risk mutations:**
  - `CaseCommandWorkspace`: `Publish Treatment Plan & Quote` (explicit patient e-consent reset warning!), `CLOSED` / override status save, `Assign Hospital & Specialist`, `Record Statutory Form C` + `useUnsavedChangesGuard`.
  - `CaseDocumentsManagerPanel`: `Approve` passport/regulatory docs + `Issue Official Document`.
  - `PathwayBuilderEditor`: `Apply Preset Template` (warns of overwriting custom stages), `Remove Stage`, `Remove Sub-Step` + `useUnsavedChangesGuard`.
  - `VisaAndTravelConciergeCard`: remove `MED-X` attendant confirmation.
  - `LeadsPipelineWorkspace`: Kanban inline stage move (staged confirmation instead of instant `onChange` mutation), bulk `Claim Selected` / `Apply Stage` (shows count & target stage), Admin `Bulk Import CSV` preview confirmation.
  - `LeadDossierWorkspace`: `LOST` status save confirmation + `useUnsavedChangesGuard`.
  - `PartnerAccommodationsWorkspace`: `Deactivate`/`Reactivate` partner hotel + `Check In`, `Complete`, `Cancel` booking buttons.
  - `manager/billing`: `Mark Paid in Full` (exact currency & balance) + `PAID`/`CANCELLED` settlement save.
  - `manager/appointments`: 1-click `Confirm` & `Complete` table actions.
  - `manager/cases`: `CLOSED`/escalated quick status save.
- [ ] **Step 2: Verify** (`npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test`).
- [ ] **Step 3: Commit** (`feat(ux-safety): add confirmation dialogs and unsaved guards across coordinator, CRM, and accommodation workspaces`).

---

### Task 3: Mandatory Confirmation Gates — Admin, Doctor, Hospital, Hotel & Patient Portals + `hotel/layout` Parity

**Files:**
- Modify: `src/app/(doctor)/doctor/cases/[id]/page.tsx`
- Modify: `src/app/(doctor)/doctor/appointments/page.tsx`
- Modify: `src/app/(doctor)/doctor/dashboard/page.tsx`
- Modify: `src/app/(admin)/admin/notifications/page.tsx`
- Modify: `src/app/(admin)/admin/users/page.tsx`
- Modify: `src/app/(admin)/admin/email-campaigns/page.tsx`
- Modify: `src/app/(admin)/admin/referral-partners/page.tsx`
- Modify: `src/app/(admin)/admin/settings/currency/page.tsx`
- Modify: `src/app/(admin)/admin/billing/create/page.tsx`
- Modify: `src/app/(admin)/admin/billing/page.tsx`
- Modify: `src/app/(admin)/admin/cases/page.tsx`
- Modify: `src/app/(admin)/admin/appointments/page.tsx`
- Modify: `src/app/(admin)/admin/compliance/page.tsx`
- Modify: `src/app/(hospital)/hospital/cases/page.tsx`
- Modify: `src/app/(hospital)/hospital/visa/page.tsx`
- Modify: `src/app/(hotel)/hotel/layout.tsx`
- Modify: `src/app/(hotel)/hotel/dashboard/page.tsx`
- Modify: `src/app/(hotel)/hotel/bookings/page.tsx`
- Modify: `src/app/(hotel)/hotel/form-c/page.tsx`
- Modify: `src/app/(hotel)/hotel/property/page.tsx`
- Modify: `src/app/(patient)/patient/billing/page.tsx`
- Modify: `src/app/(patient)/patient/accommodations/[id]/page.tsx`
- Modify: `src/app/(patient)/patient/privacy/page.tsx`
- Modify: `src/app/(patient)/patient/profile/page.tsx`
- Modify: `src/app/(patient)/patient/grievance/page.tsx`
- Modify: `src/components/clinical/PatientNextActionCard.tsx`

- [ ] **Step 1: Add `<ConfirmDialog>` gates across Doctor, Admin, Hospital, Hotel, and Patient high-risk mutations:**
  - Doctor: `Certify Fit-to-Fly` / `Save Fit-to-Fly Hold` aviation signoff confirmation; replace `doctor/appointments` instant `onChange` status `<Select>` with confirm-gated change (+ cancellation reason modal if `CANCELLED`); format `{step.status}` cleanly on `doctor/dashboard`.
  - Admin: `Send Broadcast Alert`, `Reset Pwd` & `Transfer X Selected Cases`, `Process Due Queued`, `Disable`/`Enable` referral partner, `Sync Live Forex Rates` / rate lock / manual override, Master/Milestone invoice generation + `useUnsavedChangesGuard`, case status & coordinator reassignment, appointment `Confirm`/`Complete`, compliance `Acknowledge`.
  - Hospital & Hotel: Hospital quote submit & consular VIL generation; Hotel `Confirm Stay`, `Check In` (explicit 24h Form `'C'` statutory clock notice!), `Check Out`, Form `'C'` save/filing, property deactivation + `useUnsavedChangesGuard`; bring `hotel/layout.tsx` to role-guard + `503` maintenance + `<GlobalAlertBanner>` parity with `hospital/layout.tsx`.
  - Patient: Billing final payment confirmation (invoice # + exact currency), hotel booking confirmation, unencrypted PHI DSAR export warning, `profile` allergy/medication/surgery deletion guard + `useUnsavedChangesGuard`, `HIGH`/`CRITICAL` non-ER grievance confirmation, and align `PatientNextActionCard` consent modal with `patient/journey` 3-checkbox + legal signature parity.
- [ ] **Step 2: Verify** (`npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test`).
- [ ] **Step 3: Commit** (`feat(ux-safety): add confirmation gates across doctor, admin, hospital, hotel, and patient portals`).

---

### Task 4: Route Consolidation & Navigation Declutter

**Files:**
- Modify: `src/app/inquire/page.tsx` (redirect cleanly to `/inquiry` preserving `?ref=` & UTM params)
- Modify: `src/app/(patient)/patient/appointments/page.tsx` (fix `/inquire` link at line 776 → `/inquiry`)
- Modify: `src/app/(manager)/manager/cases/[id]/treatment-plan/page.tsx` (redirect to `/manager/cases/${id}?tab=treatment_plan`)
- Modify: `src/app/(manager)/manager/cases/[id]/visa/page.tsx` (redirect to `/manager/cases/${id}?tab=visa_travel`)
- Modify: `src/app/(manager)/manager/cases/[id]/billing/page.tsx` (redirect to `/manager/cases/${id}?tab=discharge_followup`)
- Modify: `src/components/clinical/CaseCommandWorkspace.tsx` (honor initial `?tab=` query param via `window.location.search` inside `useEffect`)
- Modify: `src/app/(admin)/admin/layout.tsx` (consolidate 22 sidebar links into `≤ 15` clean groups)
- Modify: `src/app/(manager)/manager/cases/page.tsx` (collapse 6 buttons/card into 1 primary `Open Case Workspace` + compact quick-edit trigger)

- [ ] **Step 1: Implement route redirects, `?tab=` deep-link support in `CaseCommandWorkspace`, and sidebar/card-action decluttering.**
- [ ] **Step 2: Verify** (`npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build`).
- [ ] **Step 3: Commit** (`refactor(navigation): consolidate duplicate inquiry and case sub-routes and declutter admin sidebar`).

---

### Task 5: High-Density Screen Decluttering & Progressive Disclosure (`≤ 4` Chunk Rule)

**Files:**
- Modify: `src/app/(admin)/admin/analytics/page.tsx`
- Modify: `src/app/(admin)/admin/dashboard/page.tsx`
- Modify: `src/app/(admin)/admin/compliance/page.tsx`
- Modify: `src/components/crm/LeadsPipelineWorkspace.tsx`
- Modify: `src/components/crm/LeadDossierWorkspace.tsx`
- Modify: `src/app/(patient)/patient/documents/page.tsx`
- Modify: `src/app/(patient)/patient/dashboard/page.tsx`
- Modify: `src/app/(manager)/manager/billing/page.tsx`

- [ ] **Step 1: Apply progressive disclosure & chunking across the 8 most overwhelming screens:**
  - `admin/analytics`: Segment 26 KPIs + 7 charts + table into 4 `<Tabs>` (`Overview`, `Finance & Forex`, `Leads & Partners`, `Clinical Network`), wire `useCurrency()`/`PriceTag`, and swap custom inline SVG helpers for `lucide-react`.
  - `admin/dashboard`: Trim 9 KPI cards to 4 primary headline KPIs + compact secondary health row.
  - `admin/compliance`: Replace 6 decorative top metric cards with clean inline tab count badges.
  - `LeadsPipelineWorkspace`: Show 3 primary filters (`Stage`, `SLA`, `Owner`) + collapsible `More Filters` popover (`Source`, `Specialty`, `Partner`, `Temperature`) with active-filter count badge.
  - `LeadDossierWorkspace`: Split 15-field sticky right rail into 2 collapsible `<details>`/accordion groups (`Pipeline & Follow-Up` open by default; `Clinical Triage & Quote` expandable).
  - `patient/documents`: Separate into 2 clean tabs (`Medical Documents & Upload` default — Checklist → Upload → Vault immediately visible — and `Visa, Attendants & Flights` hosting `VisaAndTravelConciergeCard`, honoring `#travel-concierge` anchor to switch tabs automatically!).
  - `patient/dashboard`: Remove redundant link clutter so Care Overview stays sharply focused on `Next Actions + Active Stage + Care Team`.
  - `manager/billing`: Split `Create New Medical Bill` modal into 2 steps (`Step 1: Bill Metadata & OCR Scan` → `Step 2: Line Items & Review`).
- [ ] **Step 2: Verify** (`npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test`).
- [ ] **Step 3: Commit** (`refactor(ux-declutter): apply progressive disclosure across analytics, CRM, documents, and billing workspaces`).

---

### Task 6: Portal-Wide Readability Lift (`text-xs` → `text-sm`/`text-base`), Printable Letter Polish & Final Verification

**Files:**
- Modify: `src/app/(hospital)/hospital/visa/page.tsx` (lift printable consular VIL serif body from `text-xs` to `text-sm`/`text-base` with `max-w-prose`)
- Modify: `src/app/(hospital)/hospital/cases/page.tsx` (remove `text-xs` form wrapper)
- Modify: `src/app/(patient)/patient/accommodations/[id]/page.tsx` (remove page-wide `text-xs` wrapper)
- Modify: `src/app/(patient)/patient/journey/page.tsx` (lift legal consent text & remove `font-extrabold` / `rounded-xl` drift)
- Modify: `src/app/(hotel)/hotel/bookings/page.tsx` (swap raw `<input type="date">` for `<DatePicker>` + lift table text to `text-sm`)
- Modify: `src/app/(doctor)/doctor/patients/page.tsx` (lift allergy/medication/surgery clinical lists to `text-sm`)
- Modify: `src/app/(manager)/manager/appointments/page.tsx` (remove `text-xs` modal wrappers)
- Modify: `src/app/(admin)/admin/compliance/page.tsx` & `src/app/(admin)/admin/billing/page.tsx` (lift compliance & billing table text from `text-xs` to `text-sm`, remove `font-extrabold`)
- Modify: `src/components/clinical/CaseCommandWorkspace.tsx` (lift clinical textareas & notes to `text-sm`)

- [ ] **Step 1: Execute portal-wide readability & legacy token cleanup, ensuring `0` `font-extrabold`, `0` `rounded-2xl`/`rounded-3xl`, and clean Operate (`14px`) / Read (`16px`) typography floors.**
- [ ] **Step 2: Run full mechanical & build verification gates:**
  ```powershell
  $hits = Get-ChildItem -Path src/app,src/components -Recurse -Filter *.tsx | Select-String -Pattern 'rounded-3xl|rounded-2xl|font-black|font-extrabold|backdrop-blur|hover:-translate-y|bg-gradient-to-|window\.confirm|window\.alert'
  Write-Host "BANNED_HITS=$($hits.Count)"
  if ($hits.Count -gt 0) { exit 1 }
  npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  npm run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  & "C:\Users\Admin\.gemini\config\skills\impeccable\scripts\impeccable.cmd" detect --json "src/app" "src/components"
  & "C:\Users\Admin\.gemini\config\skills\impeccable\scripts\impeccable.cmd" detect --json --scope type "src/app" "src/components"
  ```
- [ ] **Step 3: Commit** (`style(typeset): lift clinical readability floor across portals, consents, tables, and printable consular VIL`).

