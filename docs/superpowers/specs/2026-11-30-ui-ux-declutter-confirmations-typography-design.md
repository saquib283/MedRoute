# UI/UX User-Friendliness, Confirmation Gates, Decluttering & Typography Audit Specification

**Date:** 2026-11-30  
**Application:** Afzal Healthcare (`MedRoute` — 6 Role Portals: Patient, Manager, Doctor, Admin, Hospital, Hotel + Public/Auth)  
**Evaluation Method:** Dual-agent isolated `/impeccable critique` (`A: ce506ea6-4a32-42cc-acf6-6ffc48b5548e`, Design Director; `B: a2db8ad0-49f2-4647-85cb-4addc2edf0ea`, Mechanical Detector & Quantitative Scanner)  
**Baseline Design Health Score:** `22 / 40` (**Acceptable**)

---

## 1. Executive Audit Summary

MedRoute's clinical and regulatory workflows (MHA Visa Invitation Letters, 24h BoI Form `'C'`, THOTA Form 21, IATA MEDIF Fit-to-Fly, IT Act §10A consent receipts, and MVT Leads CRM) are domain-authentic, and its cool-slate + clinical-teal palette avoids generic SaaS tropes. However, four systemic UX defects undermine user trust, safety, and clarity:

1. **Missing Pre-Action Confirmations (`P0`):** `<ConfirmDialog>` is used in only `13` of `122` `.tsx` files (`0` Manager pages, `0` Hospital pages, `0` shared `clinical/` / `crm/` / `accommodations/` workspaces). High-stakes life-safety, financial, broadcast, and consent-resetting actions execute on 1 click or dropdown `onChange`.
2. **Zero Unsaved-Changes Protection (`P0`):** `0` `beforeunload` or in-app navigation guards exist across long multi-field clinical/financial forms (`patient/profile`, `CaseCommandWorkspace`, `PathwayBuilderEditor`, `LeadDossierWorkspace`, `admin/billing/create`, `hotel/property`), and preset clicks in `PathwayBuilderEditor` silently wipe custom stages.
3. **`12px` (`text-xs`) Typographic Compression (`P1`):** `text-xs` appears `1,638` times across `src/app` and `src/components` — baked into foundational UI primitives (`Input`, `Select`, `Button size="sm"`, `ConfirmDialog`, `Toast`, `NotificationBell`) and entire page/form wrappers, pushing patient legal consents, clinical tables, and printable consular VIL documents (`hospital/visa/page.tsx:476`) below the `14px–16px` readability floor. Also `12` legacy `font-extrabold` and `197` `uppercase` micro-labels flatten visual hierarchy.
4. **Screen Clutter, Cognitive Overload & Route Duplication (`P1`):** Screens routinely exceed Cowan's `≤ 4` working-memory chunk limit (`admin/analytics`: `26` KPI cards + `7` bar charts + `1` 8-col table on one scroll; `LeadsPipelineWorkspace`: `6` KPI toggles + `7` `<Select>` filters + `9` Kanban columns; `patient/documents`: `5` stacked workflows burying file upload beneath a full flight/attendant concierge form; `admin/layout`: `22` sidebar items; duplicate `/inquire` vs `/inquiry` routes and legacy `/manager/cases/[id]/*` sub-routes duplicating `CaseCommandWorkspace`).

---

## 2. Target Typography & Role Scale (Operate + Read Mode)

Preserve `Plus Jakarta Sans` (paired with `Noto Sans Arabic`, `Noto Sans Bengali`, `ui-monospace`, and `Georgia` serif for official legal/consular statements) while raising readability and sharpening hierarchy:

| Semantic Role | Font Size & Weight | Line Height / Features | Usage |
| :--- | :--- | :--- | :--- |
| **Page Title (`H1`)** | `text-2xl` (`24px`) · `font-semibold` | `leading-tight`, `tracking-tight`, `text-wrap: balance` | `PageHeader` & portal screen titles |
| **Section Heading (`H2`)** | `text-lg` (`18px`) · `font-semibold` | `leading-snug`, `text-wrap: balance` | Major card/section anchors |
| **Card / Modal Title (`H3`)** | `text-base` (`16px`) · `font-semibold` | `leading-snug` | Card headers, `<Modal>` & `<ConfirmDialog>` titles |
| **KPI Metric Figure** | `text-2xl` (`24px`) · `font-semibold` | `tabular-nums`, `tracking-tight` | `StatCard` primary counters (remove `font-extrabold`) |
| **Read-Mode Body Prose** | `text-base` (`16px`) · `font-normal` | `leading-relaxed`, `max-w-prose` (`65ch`) | Legal consents, printable VIL letters, `/privacy`, `/terms`, discharge instructions |
| **Operate-Mode Primary Text** | `text-sm` (`14px`) · `font-normal` / `font-medium` | `leading-normal` | Table cells, form inputs/textareas, dropdown options, `ConfirmDialog` messages, buttons, toasts, sidebar items |
| **Form Labels & Compact Buttons** | `text-[13px]`–`text-sm` (`13–14px`) · `font-medium` | `leading-snug` | `Input`/`Select`/`DatePicker` labels, `Button size="sm"`, inline validation errors |
| **Sparse Metadata & Badges** | `text-xs` (`12px`) · `font-medium` | `tabular-nums` | Timestamps, reference IDs, status badges, table `<th>` column headers only (never body prose or form controls!) |

- **Strict Rules:** `0` occurrences of `font-extrabold` / `font-black`; limit `uppercase tracking-wide` strictly to `<th>` headers and sidebar group eyebrows; sync `<html lang dir>` dynamically when RTL (`Arabic`) locale is active.

---

## 3. Target Confirmation-Gate Policy (Risk-Tiered Matrix)

Not every button needs a confirmation dialog (low-risk reads, filters, and easily reversible inline notes stay 1-click for Alex's speed). **Mandatory `<ConfirmDialog>` (with structured key-value `details` summary)** applies strictly to **5 high-consequence action classes**:

1. **Irreversible Clinical & Legal Signoffs:** Fit-to-Fly clearance/hold (`doctor/cases/[id]`), publishing/revising Treatment Plan resetting patient e-consent (`CaseCommandWorkspace` parity with Doctor portal), consular VIL generation (`hospital/visa`), hospital clinical opinion submission (`hospital/cases`), statutory BoI Form `'C'` filing (`hotel/form-c`, `CaseCommandWorkspace`, `admin/compliance`), and Hotel `Check In` (explicitly starting the 24h Form C statutory timer).
2. **Financial & Escrow Mutations:** Patient invoice payment (`patient/billing`), `Mark Paid in Full` / `CANCELLED` invoice (`manager/billing`), consolidated/milestone invoice issuance & partner UTR payout settlement (`admin/billing`), live forex sync / manual rate lock (`admin/settings/currency`), and patient hotel reservation booking (`patient/accommodations/[id]`).
3. **Destructive / Deactivation / Access Changes:** Deactivating partner hotels (`PartnerAccommodationsWorkspace`), disabling referral partners (`admin/referral-partners`), `Reset Pwd` & bulk case reassignment (`admin/users`), closing a case or using an Admin override (`CaseCommandWorkspace`, `admin/cases`, `manager/cases`), deleting medical history items (`patient/profile`), removing `MED-X` attendants (`VisaAndTravelConciergeCard`), overwriting pathway presets or deleting stages (`PathwayBuilderEditor`), and cancelling appointments (`doctor/appointments` — replacing instant `onChange`!).
4. **Mass-Blast Communications & Bulk CRM Mutations:** `Send Broadcast Alert` (`admin/notifications`), `Process Due Queued` campaigns (`admin/email-campaigns`), bulk CRM `Claim Selected` / `Apply Stage` / `Bulk Import CSV` (`LeadsPipelineWorkspace`), and marking leads `LOST` (`LeadDossierWorkspace`).
5. **Sensitive Privacy & Unsaved-Work Exits:** Downloading unencrypted PHI DSAR JSON (`patient/privacy`), `HIGH`/`CRITICAL` non-ER grievance confirmation (`patient/grievance`), and browser/navigation exit when long clinical/billing forms are dirty (`useUnsavedChangesGuard`).

---

## 4. Target Decluttering & Information Architecture Simplification

1. **Eliminate Duplicate Routes:** Redirect `/inquire` → `/inquiry` (fix `patient/appointments:776`); redirect `/manager/cases/[id]/{treatment-plan,visa,billing}` → deep-linked `CaseCommandWorkspace` tabs (`?tab=...`).
2. **Progressive Disclosure on Monolithic Screens (`≤ 4` Chunk Rule):**
   - `admin/analytics`: Split 26 KPIs + 7 charts + table into 4 `<Tabs>` (`Overview`, `Finance & Forex`, `Leads & Partners`, `Clinical Network`) with live `useCurrency()`/`PriceTag`.
   - `admin/dashboard`: Trim 9 KPI cards to `4` headline KPIs + compact operational health strip.
   - `admin/compliance`: Replace 6 decorative top metric boxes with inline tab counters.
   - `admin/layout`: Consolidate 22 sidebar links into `≤ 15` clear destinations.
   - `LeadsPipelineWorkspace`: Keep `3` primary filters (`Stage`, `SLA`, `Owner`) visible + collapsible `More Filters` popover (`Source`, `Specialty`, `Partner`, `Temperature`).
   - `LeadDossierWorkspace`: Split 15-field sticky rail into 2 collapsible groups (`Pipeline & Follow-Up` open by default; `Clinical Triage & Quote` expandable).
   - `patient/documents`: Move `VisaAndTravelConciergeCard` to a `Travel & Visa` tab so `Documents` puts `Checklist → Upload → Vault` front and center.
   - `manager/billing`: Split `Create New Medical Bill` modal into 2 steps (`1. Bill & OCR Scan` → `2. Line Items & Review`).
   - `manager/cases`: Reduce 6 buttons per case card to 1 primary `Open Case Workspace` + compact overflow menu.
3. **Accessibility & Shell Parity:** Full ARIA keyboard combobox navigation (`ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter` + `aria-activedescendant`) in `Select.tsx` and `PhoneInput.tsx`; unify `Badge`/`StatusBadge`; add role/maintenance/`GlobalAlertBanner` parity to `hotel/layout.tsx`; gate `/login` demo passwords behind non-production / `NEXT_PUBLIC_ENABLE_DEMO_ACCOUNTS === 'true'`.

