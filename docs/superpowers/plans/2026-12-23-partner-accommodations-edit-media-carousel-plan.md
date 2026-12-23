# Partner Accommodations Dedicated Edit Page, Direct Photo Uploads & Gallery Carousels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the cramped Admin Partner Hotel edit modal with a full-featured dedicated edit page (`/admin/accommodations/[id]/edit`), replace manual image URL inputs across Admin and Hotel portals with persistent direct file uploads, and introduce an accessible native scroll-snap gallery carousel across all accommodation cards, previews, editors, and patient detail views.

**Architecture:** Extract `PartnerHotelCreateForm` into a shared `PartnerHotelForm` (`mode: 'create' | 'edit'`) routed at `/admin/accommodations/create` and `/admin/accommodations/[id]/edit`. Persist uploaded hotel imagery (JPEG/PNG/WebP with magic-byte verification) inside `storage/uploads/accommodations/` (automatically persisted across CloudPanel VPS deploys via `/home/neutara/current/storage -> /home/neutara/shared/storage`) and serve immutable cached images via `/api/v1/accommodations/media/[filename]` without any Prisma schema migration (existing `Hotel.images` JSON array and single-slash URL allowlist support it natively). Build one reusable native scroll-snap `<AccommodationGalleryCarousel>` component (`card` and `hero` variants) following modern web accessibility, overscroll containment, and CSS `order`-based continuous looping patterns.

**Tech Stack:** Next.js 16.2.9 (App Router, async `params: Promise<...>`), React 19, TypeScript, Tailwind CSS v4, Prisma 6.19.3 (MySQL), `next-intl` (`en`, `uz`, `ru`), Jest + ts-jest.

**Audit Baseline:** Conducted directly against `src/components/accommodations/PartnerAccommodationsWorkspace.tsx`, `src/components/accommodations/PartnerHotelCreateForm.tsx`, `src/components/accommodations/HotelDirectoryPreviewCard.tsx`, `src/app/(hotel)/hotel/property/page.tsx`, `src/app/(patient)/patient/accommodations/page.tsx`, `src/app/(patient)/patient/accommodations/[id]/page.tsx`, `src/app/api/v1/accommodations/route.ts`, `src/lib/services/accommodations.service.ts`, `src/lib/services/document-storage.service.ts`, `src/proxy.ts`, and `DESIGN.md`.

## Global Constraints

- **Next.js 16 Dynamic Params:** Every new dynamic page and route handler (`/admin/accommodations/[id]/edit/page.tsx`, `/api/v1/accommodations/media/[filename]/route.ts`) must `await params` (Server/Route Handler) or unwrap via `React.use(params)` (Client Component).
- **Zero Schema Migration:** Store uploaded image paths as `/api/v1/accommodations/media/hotel_<uuid>.<ext>` in `Hotel.images` (`Json?`); preserve full backwards compatibility with existing external `https://...` URLs already stored on seeded hotels.
- **Strict PHI Storage Isolation:** Store hotel photography exclusively in `storage/uploads/accommodations/` (separate from patient ePHI in `storage/uploads/`), enforce strict UUID filename regex (`^hotel_[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$`), validate binary magic bytes (JPEG, PNG, WebP only — reject SVG/HTML/PDF), and cap single photo size at 10 MB and max 15 photos per hotel.
- **VPS Deploy Persistence:** Keep upload directory under `storage/uploads/accommodations/` so `scripts/deploy-cloudpanel.sh`'s `storage` symlink to `/home/neutara/shared/storage` persists all uploaded images across deployments and daily backup crons.
- **Design System (`DESIGN.md`):** Restrained clinical teal (`#146c62`), `8px`/`6px` geometry, hairline `border-surface-200` white sheets on `#f8fafc`, logical RTL classes (`start-`, `end-`, `ms-`, `me-`, `ps-`, `pe-`), minimum `44px` interactive targets on buttons/inputs/gallery actions, and `<ConfirmDialog>` gating on commercial rate/fee/status changes.
- **Carousel Web Standards (`modern-web-guidance` `carousel`):** Native horizontal scroll + `scroll-snap-type: x mandatory`, `overscroll-behavior-x: contain` (never shorthand), `touch-action: manipulation`, `scroll-behavior: smooth` only inside `@media (prefers-reduced-motion: no-preference)`, semantic `aria-roledescription="carousel"` + `slide`, polite `role="status"` live region silent on mount, `>= 24x24px` WCAG 2.5.8 marker targets, non-color active marker indicator (WCAG 1.4.1), `scrollend` with debounced `scroll` fallback, and CSS `order` looping with `--children-count` fallback when `sibling-count()` is unsupported.
- **Localization:** Add all new UI copy and ARIA labels across all three locales (`src/messages/en/`, `src/messages/uz/`, `src/messages/ru/`).

---

## Audit Summary: Gaps Identified

### 1. Edit Modal Missing Functionality (vs. Create Page & `Hotel` Schema)
| Feature / Field | Dedicated Create Page | Current Edit Modal | Root Cause |
| :--- | :--- | :--- | :--- |
| Nearest linked hospital (`nearHospitalId`) | Searchable `Select` + auto-fill city | **Missing entirely** | Never wired into modal state or `PUT` payload |
| Directory visibility (`isActive`) | Active Partner vs. Inactive Draft radio cards | **Missing** in edit form | Only exposed as separate card button |
| Live USD→Patient Currency & 5-night economics | Live `PriceTag` + Gross / Fee / Net breakdown | **Missing** | Cramped modal layout |
| Amenities management | Categorized clinical & hospitality chips + custom tags | Raw comma-separated text input | Prone to typos breaking localized labels |
| Concierge phone | International `PhoneInput` + country code selector | Raw text input | Inconsistent phone formats |
| Star rating presets | Quick `3★`–`5★` chips + numeric input | Raw numeric input | Missing ergonomic shortcuts |
| Photo gallery management | URL paste + starter URLs (no upload) | Tiny 3-row URL `<textarea>` | No file upload, no preview, no cover select, no reorder |
| Live directory preview & readiness | Sticky `HotelDirectoryPreviewCard` + checklist | **Missing** | Blind edits |
| Validation & unsaved guard | `validatePartnerHotelDraft` + `useUnsavedChangesGuard` | Native `required` only | Accidental dismissal loses edits |
| Operational context | N/A | **Missing** | No booking count or linked hotel staff visibility during edits |

### 2. Direct Photo Upload Gaps
- All three hotel editors (`/admin/accommodations/create`, Admin Edit Modal, and `/hotel/property`) require pasting external URLs or picking 4 hardcoded Unsplash links.
- No accommodation media storage service or upload/serving API exists; existing `document-storage.service.ts` is tightly coupled to private patient ePHI (`Document` table, PDF/JPG/PNG only, no WebP, `Cache-Control: private, no-store`).

### 3. Gallery Carousel Gaps
- Admin & Manager directory cards (`PartnerAccommodationsWorkspace.tsx`), Patient directory cards (`patient/accommodations/page.tsx`), and `HotelDirectoryPreviewCard.tsx` render only `images[0]`, hiding all other gallery photos.
- Patient hotel detail page (`patient/accommodations/[id]/page.tsx`) uses manual state swapping without native horizontal scroll-snap, touch swipe, Prev/Next buttons, looping, or screen-reader slide announcements.
- Gallery editors lack an interactive carousel preview and slide reordering controls.

---

## File Structure Map

### New Files
- `src/lib/services/accommodation-media.service.ts` — Magic-byte image validation (JPEG/PNG/WebP, <= 10 MB), disk persistence in `storage/uploads/accommodations/`, strict UUID filename reader, and reference-checked orphan file cleanup.
- `src/lib/services/__tests__/accommodation-media.service.test.ts` — Unit tests for validation, storage, traversal prevention, and orphan cleanup.
- `src/app/api/v1/accommodations/media/route.ts` — `POST` multipart upload endpoint for `ADMIN`.
- `src/app/api/v1/accommodations/media/[filename]/route.ts` — `GET`/`HEAD` immutable image streaming endpoint + `DELETE` orphan cleanup endpoint.
- `src/app/api/v1/hotel/property/media/route.ts` — `POST` multipart upload endpoint scoped to `HOTEL` partner accounts (and `ADMIN`).
- `src/app/api/v1/accommodations/media/__tests__/media-routes.test.ts` — Route handler tests covering RBAC, upload validation, streaming headers, and cleanup.
- `src/components/accommodations/AccommodationGalleryCarousel.tsx` — Reusable accessible native scroll-snap carousel (`variant: 'card' | 'hero'`).
- `src/components/accommodations/AccommodationPhotoUploader.tsx` — Drag-and-drop multi-file uploader + live carousel preview + reorder/cover/remove gallery manager.
- `src/components/accommodations/PartnerHotelForm.tsx` — Unified dedicated Partner Hotel workspace supporting `mode: 'create' | 'edit'`.
- `src/app/(admin)/admin/accommodations/[id]/edit/page.tsx` — Dedicated Admin Partner Hotel Edit route (`params: Promise<{ id: string }>`).

### Modified Files
- `src/proxy.ts` — Allow public `GET`/`HEAD` reads on `/api/v1/accommodations/media/*` while keeping `POST`/`DELETE` JWT-protected.
- `src/app/api/v1/accommodations/route.ts` — Include `_count.bookings` and `staffUsers` summary for `ADMIN` single-hotel `GET ?id=...` queries.
- `src/lib/services/accommodations.service.ts` — Enforce max 15 images per hotel and clean up unreferenced local `/api/v1/accommodations/media/*` files when images are removed on `updatePartnerHotel` / `updateOwnHotelProfile`.
- `src/lib/validation/hotel-form.ts` — Export `MAX_HOTEL_IMAGES = 15`, `MAX_HOTEL_IMAGE_SIZE_BYTES = 10 * 1024 * 1024`, `ALLOWED_HOTEL_IMAGE_MIME_TYPES`, `isManagedAccommodationMediaUrl()`, and `extractAccommodationMediaFilename()`.
- `src/app/globals.css` — Add `.accommodation-carousel-track` scroll-snap, `overscroll-behavior-x: contain`, reduced-motion smooth scroll, and CSS `order` looping rules.
- `src/components/accommodations/PartnerHotelCreateForm.tsx` — Thin compatibility wrapper rendering `<PartnerHotelForm mode="create" />`.
- `src/components/accommodations/HotelDirectoryPreviewCard.tsx` — Upgrade `coverImageUrl` to `images?: string[]` rendered via `<AccommodationGalleryCarousel variant="card" />`.
- `src/components/accommodations/PartnerAccommodationsWorkspace.tsx` — Replace Edit modal & button with `<Link href="/admin/accommodations/${hotel.id}/edit">`, remove obsolete edit modal state/JSX, and render `<AccommodationGalleryCarousel variant="card" />` on directory cards.
- `src/app/(admin)/admin/layout.tsx` — Add breadcrumb mapping for `/admin/accommodations/[id]/edit`.
- `src/app/(hotel)/hotel/property/page.tsx` — Replace URL inputs with `<AccommodationPhotoUploader uploadEndpoint="/api/v1/hotel/property/media" />` and pass `images` to `<HotelDirectoryPreviewCard>`.
- `src/app/(patient)/patient/accommodations/page.tsx` — Render `<AccommodationGalleryCarousel variant="card" />` on patient hotel cards.
- `src/app/(patient)/patient/accommodations/[id]/page.tsx` — Render `<AccommodationGalleryCarousel variant="hero" />` with synchronized thumbnail rail.
- `src/messages/{en,uz,ru}/{admin,clinical,portals,patient}.json` — Full 3-locale translations for edit page, uploader, and carousel controls/ARIA labels.

---

### Task 1: Accommodation Media Storage & Validation Service

**Files:**
- Modify: `src/lib/validation/hotel-form.ts`
- Create: `src/lib/services/accommodation-media.service.ts`
- Test: `src/lib/services/__tests__/accommodation-media.service.test.ts`

**Interfaces:**
- Produces from `src/lib/validation/hotel-form.ts`:
  - `MAX_HOTEL_IMAGES = 15`
  - `MAX_HOTEL_IMAGE_SIZE_BYTES = 10 * 1024 * 1024`
  - `ALLOWED_HOTEL_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const`
  - `ACCOMMODATION_MEDIA_URL_PREFIX = '/api/v1/accommodations/media/'`
  - `isManagedAccommodationMediaUrl(url: string): boolean`
  - `extractAccommodationMediaFilename(url: string): string | null`
- Produces from `src/lib/services/accommodation-media.service.ts`:
  - `validateAccommodationImageBuffer(buffer: Buffer, fileName: string, mimeType: string): { valid: true; canonicalMime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: '.jpg' | '.png' | '.webp' } | { valid: false; message: string }`
  - `saveAccommodationImage(file: File): Promise<{ ok: true; filename: string; url: string; canonicalMime: string; fileSize: number } | { ok: false; message: string }>`
  - `readAccommodationImage(filename: string): Promise<{ buffer: Buffer; mimeType: string; filename: string } | null>`
  - `cleanupOrphanedAccommodationMedia(candidateUrls: string[], excludeHotelId?: string): Promise<{ deleted: string[]; retained: string[] }>`

- [ ] **Step 1: Write failing tests for magic-byte validation, WebP support, path traversal defense, and orphan cleanup**

Create `src/lib/services/__tests__/accommodation-media.service.test.ts` covering:
- Accepts valid JPEG (`FF D8 FF E0 ...`), PNG (`89 50 4E 47 0D 0A 1A 0A ...`), and WebP (`RIFF....WEBP`) buffers.
- Rejects SVG (`<svg ...>`), PDF (`%PDF-1.4`), spoofed `.jpg` with PNG bytes, empty files, and buffers > 10 MB.
- `readAccommodationImage('../secret.pdf')` and `readAccommodationImage('doc_123.jpg')` return `null` (strict regex `^hotel_[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$`).
- `cleanupOrphanedAccommodationMedia` skips external `https://...` URLs, retains files still referenced in any `Hotel.images` row, and deletes truly unreferenced `hotel_<uuid>.<ext>` files.

- [ ] **Step 2: Run test to verify failure**

Run: `npx jest src/lib/services/__tests__/accommodation-media.service.test.ts`
Expected: FAIL (`Cannot find module '@/lib/services/accommodation-media.service'`).

- [ ] **Step 3: Add media constants/helpers to `src/lib/validation/hotel-form.ts` and implement `src/lib/services/accommodation-media.service.ts`**

Implement:
- `ACCOMMODATION_UPLOAD_DIR = path.join(process.cwd(), 'storage', 'uploads', 'accommodations')`.
- WebP magic-byte check: `buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP'`.
- Canonical extension normalization (`.jpeg` -> `.jpg`).
- Strict UUID regex validation on read and delete so patient files in parent `storage/uploads/` can never be touched.
- Orphan cleanup queries `prisma.hotel.findMany({ select: { id: true, images: true } })`, collects every referenced managed filename across all hotels, and only unlinks filenames with zero references.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx jest src/lib/services/__tests__/accommodation-media.service.test.ts src/lib/validation/__tests__/hotel-form.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/validation/hotel-form.ts src/lib/services/accommodation-media.service.ts src/lib/services/__tests__/accommodation-media.service.test.ts
git commit -m "feat(accommodations): add isolated accommodation media validation and storage service"
```

---

### Task 2: Media Upload, Serving & Cleanup API Routes + Proxy & Service Wiring

**Files:**
- Create: `src/app/api/v1/accommodations/media/route.ts`
- Create: `src/app/api/v1/accommodations/media/[filename]/route.ts`
- Create: `src/app/api/v1/hotel/property/media/route.ts`
- Modify: `src/proxy.ts:75-86`
- Modify: `src/app/api/v1/accommodations/route.ts:34-54`
- Modify: `src/lib/services/accommodations.service.ts:170-220,400-560`
- Test: `src/app/api/v1/accommodations/media/__tests__/media-routes.test.ts`
- Test: `src/lib/services/__tests__/accommodations.service.test.ts`

**Interfaces:**
- Consumes: `saveAccommodationImage`, `readAccommodationImage`, `cleanupOrphanedAccommodationMedia` from Task 1.
- Produces:
  - `POST /api/v1/accommodations/media` (ADMIN only) -> `201 { success: true, data: { media: Array<{ url, filename, mimeType, fileSize }> } }`
  - `POST /api/v1/hotel/property/media` (HOTEL scoped / ADMIN) -> `201 { success: true, data: { media: Array<{ url, filename, mimeType, fileSize }> } }`
  - `GET / HEAD /api/v1/accommodations/media/[filename]` (public read, immutable cache) -> `200` image bytes (`Content-Type`, `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=31536000, immutable`)
  - `DELETE /api/v1/accommodations/media/[filename]` (ADMIN or HOTEL) -> `200 { success: true, data: { deleted: boolean } }`
  - `GET /api/v1/accommodations?id=...&includeInactive=true` (ADMIN) -> includes `_count: { bookings }` and `staffUsers: Array<{ id, fullName, email, isActive }>` on `data.hotel`.

- [ ] **Step 1: Write failing route handler & service tests**

Create `src/app/api/v1/accommodations/media/__tests__/media-routes.test.ts` testing:
- `POST /api/v1/accommodations/media` returns `403` for `MANAGER`/`PATIENT`/`HOTEL`, `400` for missing or invalid files, and `201` with uploaded media metadata for `ADMIN`.
- `POST /api/v1/hotel/property/media` succeeds for scoped `HOTEL` user and rejects `PATIENT`/`MANAGER`.
- `GET /api/v1/accommodations/media/[filename]` returns `200` with immutable cache headers for valid files and `404` for unknown or traversal filenames.
- `DELETE /api/v1/accommodations/media/[filename]` enforces auth (`ADMIN`/`HOTEL`) and calls orphan cleanup.
- Update `src/lib/services/__tests__/accommodations.service.test.ts` to verify `images` max length (15), orphan cleanup call when removing local images on `PUT`, and `_count`/`staffUsers` returned on ADMIN single-hotel `GET`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx jest src/app/api/v1/accommodations/media/__tests__/media-routes.test.ts src/lib/services/__tests__/accommodations.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement routes, proxy rule, and service updates**

- In `src/proxy.ts`, add `isPublicAccommodationMediaRead`:
  ```ts
  const isPublicAccommodationMediaRead =
    pathname.startsWith('/api/v1/accommodations/media/') &&
    (request.method === 'GET' || request.method === 'HEAD');
  ```
  Include it alongside `isPublicCurrencyRatesRead` so all portals (`ADMIN`, `MANAGER`, `PATIENT`, `HOTEL`) load gallery images with browser caching while `POST`/`DELETE` stay JWT-protected.
- Implement `POST /api/v1/accommodations/media` (`ADMIN` only), `POST /api/v1/hotel/property/media` (`resolveScopedHotelContext`), and `GET`/`HEAD`/`DELETE /api/v1/accommodations/media/[filename]` using `params: Promise<{ filename: string }>` (`const { filename } = await params;`).
- In `src/app/api/v1/accommodations/route.ts`, when `hotelIdParam` is set and `authUser?.role === 'ADMIN'`, include `_count: { select: { bookings: true } }` and `staffUsers: { select: { id: true, fullName: true, email: true, isActive: true } }`.
- In `src/lib/services/accommodations.service.ts`, cap `images` array at `.max(MAX_HOTEL_IMAGES)` in Zod schemas, and after `prisma.hotel.update(...)` succeeds in `updatePartnerHotel` and `updateOwnHotelProfile`, compute removed managed URLs (`prevImages` minus `nextImages`) and call `void cleanupOrphanedAccommodationMedia(removedUrls)` best-effort.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx jest src/app/api/v1/accommodations/media/__tests__/media-routes.test.ts src/lib/services/__tests__/accommodations.service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/proxy.ts src/app/api/v1/accommodations/route.ts src/app/api/v1/accommodations/media src/app/api/v1/hotel/property/media src/lib/services/accommodations.service.ts src/lib/services/__tests__/accommodations.service.test.ts
git commit -m "feat(accommodations): add accommodation photo upload, serving, and orphan cleanup APIs"
```

---

### Task 3: Accessible Native Scroll-Snap Gallery Carousel Component

**Files:**
- Modify: `src/app/globals.css`
- Create: `src/components/accommodations/AccommodationGalleryCarousel.tsx`
- Test: `src/components/accommodations/__tests__/AccommodationGalleryCarousel.test.ts`

**Interfaces:**
- Produces `AccommodationGalleryCarousel`:
  ```ts
  export interface AccommodationGalleryCarouselProps {
    images: string[];
    altPrefix: string;
    variant?: 'card' | 'hero';
    aspectClassName?: string;
    className?: string;
    fallbackImageUrl?: string;
    showCounter?: boolean;
    showThumbnails?: boolean;
    priorityFirstImage?: boolean;
    overlays?: React.ReactNode;
    onActiveIndexChange?: (index: number) => void;
    labels?: {
      carouselLabel?: string;
      previousLabel?: string;
      nextLabel?: string;
      slidesGroupLabel?: string;
      chooseSlideLabel?: string;
      slideOf?: (current: number, total: number) => string;
      goToSlide?: (index: number) => string;
      emptyLabel?: string;
    };
  }
  ```

- [ ] **Step 1: Add carousel CSS primitives to `src/app/globals.css`**

Add `.accommodation-carousel-track`, `.accommodation-carousel-slide`, smooth-scroll gated inside `@media (prefers-reduced-motion: no-preference)`, `overscroll-behavior-x: contain` (axis-specific only), `touch-action: manipulation`, and CSS `order` looping rules using `var(--children-count, sibling-count())` on `:first-child` and `:last-child` (matching `modern-web-guidance` `carousel` guide).

- [ ] **Step 2: Write unit tests for carousel index/sanitization/looping helpers**

Create `src/components/accommodations/__tests__/AccommodationGalleryCarousel.test.ts` verifying:
- Filters unsafe URLs and deduplicates gracefully, falling back to `fallbackImageUrl` when provided.
- Computes visual-order adjacent target index cleanly for finite (`2` slides) and looping (`>= 3` slides) modes.
- Computes parking mode (`first-parked`, `last-parked`, `none`) accurately for 3, 4, and 5+ slides.

- [ ] **Step 3: Implement `AccommodationGalleryCarousel.tsx`**

Key behaviors strictly implementing the `modern-web-guidance` `carousel` guide:
- Native horizontal scroll track (`role="group" aria-label={slidesGroupLabel} tabIndex={0}`) with CSS `scroll-snap-type: x mandatory` and `overscroll-behavior-x: contain`.
- Prev/Next HTML `<button type="button">` controls placed before the track in DOM order, visually positioned over start/end edges (`pointer-events-none` wrapper, `pointer-events-auto` buttons), calling `e.stopPropagation()` so embedded card clicks stay clean.
- Focus transfer when a Prev/Next button disables in 2-slide finite mode (redirect focus to the opposite control so keyboard focus is never lost).
- One `<button>` marker per slide (`aria-current="true"` on active), with `min-w-[24px] min-h-[24px]` hit target via transparent padding (`background-clip: padding-box`) and non-color active state (expanded pill width + high-contrast ring + color).
- Settled-scroll tracking via native `scrollend` with debounced `scroll` listener fallback only when `!('onscrollend' in window)`; `requestAnimationFrame`-throttled live marker sync skipped during pending scripted scrolls; polite visually hidden `<p className="sr-only" role="status" aria-live="polite">` silent on initial mount.
- Continuous CSS `order` parking when `slides.length >= 3` with `--children-count` set only when `!CSS.supports('order: sibling-count()')`, instant compensated scroll with `scroll-snap-type: none` + `overflow-x: hidden` restored 2 animation frames later, and `--current: initial` sequential trip on marker clicks.
- In `variant="hero"`, includes optional synchronized thumbnail strip (44px+ hit targets, active border + ring) and `1 / N` counter pill; first image uses `loading="eager"` + `fetchPriority="high"` when `priorityFirstImage` is true.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx jest src/components/accommodations/__tests__/AccommodationGalleryCarousel.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/globals.css src/components/accommodations/AccommodationGalleryCarousel.tsx src/components/accommodations/__tests__/AccommodationGalleryCarousel.test.ts
git commit -m "feat(accommodations): add accessible native scroll-snap AccommodationGalleryCarousel"
```

---

### Task 4: Drag-and-Drop Photo Uploader & Reorderable Gallery Manager

**Files:**
- Create: `src/components/accommodations/AccommodationPhotoUploader.tsx`

**Interfaces:**
- Consumes: `AccommodationGalleryCarousel` (Task 3), `MAX_HOTEL_IMAGES`, `MAX_HOTEL_IMAGE_SIZE_BYTES`, `ALLOWED_HOTEL_IMAGE_MIME_TYPES`, `isManagedAccommodationMediaUrl`, `extractAccommodationMediaFilename` (Task 1).
- Produces:
  ```ts
  export interface AccommodationPhotoUploaderProps {
    images: string[];
    onChange: (nextImages: string[]) => void;
    uploadEndpoint: '/api/v1/accommodations/media' | '/api/v1/hotel/property/media';
    propertyName?: string;
    maxImages?: number;
    disabled?: boolean;
    error?: string;
    onSessionUploadsChange?: (uploadedUrls: string[]) => void;
  }
  ```

- [ ] **Step 1: Implement `AccommodationPhotoUploader.tsx`**

Include:
- **Primary Upload Dropzone:** Accessible button/label + hidden `<input type="file" accept="image/jpeg,image/png,image/webp" multiple>` supporting drag-over visual highlight (`border-primary-600 bg-primary-50/50`), click-to-browse, and paste-to-upload.
- **Client Validation & Upload Queue:** Validates file type (`image/jpeg`, `image/png`, `image/webp`), file size (`<= 10 MB`), and remaining slots (`<= 15`). Uploads via `FormData` `POST` to `uploadEndpoint`, displaying per-file uploading placeholders with spinner and clear inline errors if any file fails.
- **Live Gallery Carousel Preview:** When `images.length > 0`, displays `<AccommodationGalleryCarousel variant="hero" showCounter showThumbnails={false} />` right above the management grid so admins/partners immediately see how the slides swipe in the live directory.
- **Reorderable Management Grid:** Displays each uploaded (or legacy external) photo card with:
  - Cover badge on index `0` (`Cover Photo`)
  - **Set Cover** button (for `idx > 0`)
  - **Move Left / Move Right** (`ChevronLeft` / `ChevronRight` with `rtl-flip`, `min-h-[44px] min-w-[44px]`) to reorder carousel sequence cleanly
  - **Remove** button (`min-h-[44px] min-w-[44px]`): removes from `images`, and if the removed image was uploaded in the current unsaved session (managed URL), immediately calls `DELETE /api/v1/accommodations/media/<filename>` best-effort so cancelled uploads don't leave orphaned files on disk!
- **No external URL input boxes or Unsplash stock presets** (directly fulfilling user request to replace media links with real uploads while still gracefully displaying, reordering, and deleting any existing external URLs on legacy seeded hotels).

- [ ] **Step 2: Verify lint and typecheck on the new component**

Run: `npx eslint src/components/accommodations/AccommodationPhotoUploader.tsx src/components/accommodations/AccommodationGalleryCarousel.tsx`
Expected: 0 errors, 0 warnings.

- [ ] **Step 3: Commit**

```bash
git add src/components/accommodations/AccommodationPhotoUploader.tsx
git commit -m "feat(accommodations): add drag-and-drop AccommodationPhotoUploader with carousel preview and reordering"
```

---

### Task 5: Unified Partner Hotel Form & Dedicated Admin Edit Page (`/admin/accommodations/[id]/edit`)

**Files:**
- Create: `src/components/accommodations/PartnerHotelForm.tsx`
- Create: `src/app/(admin)/admin/accommodations/[id]/edit/page.tsx`
- Modify: `src/components/accommodations/PartnerHotelCreateForm.tsx`
- Modify: `src/app/(admin)/admin/layout.tsx:280-292`

**Interfaces:**
- Consumes: `AccommodationPhotoUploader` (Task 4), `HotelDirectoryPreviewCard`, `validatePartnerHotelDraft`, `parseInternationalPhone`, `combineInternationalPhone`, `calculateHotelCommercials`.
- Produces:
  - `PartnerHotelForm({ mode: 'create' | 'edit', hotelId?: string })`
  - Dedicated route `/admin/accommodations/[id]/edit`

- [ ] **Step 1: Build `PartnerHotelForm.tsx` from `PartnerHotelCreateForm.tsx` with full `edit` mode parity**

Key `mode="edit"` capabilities:
1. Loads `GET /api/v1/accommodations?id=${encodeURIComponent(hotelId)}&includeInactive=true` alongside `/api/v1/admin/hospitals` and `/api/v1/admin/settings`.
2. Renders a structured loading skeleton while fetching and a clear Not Found recovery card if the hotel ID does not exist.
3. Renders an **Operational Context Bar** above the form in edit mode showing:
   - Live `Active Partner` / `Inactive` badge
   - Historical stays booked count (`_count.bookings`)
   - Linked Hotel Portal staff accounts (`staffUsers`, showing concierge email/status or "No portal login assigned yet")
   - Quick link to view directory (`Back to Directory`)
4. Hydrates ALL form sections identically to Create:
   - **Section 1 — Property Identity & Hospital Proximity:** `name`, `city` (with hospital hub quick chips), `address`, `nearHospitalId` (searchable hospital selector — **previously missing in modal**), `distanceKm`.
   - **Section 2 — Pricing, Star Rating & Service Fee:** `nightlyRateUsd` (with live converted `PriceTag`), `commissionPercent`, `starRating` (with `3★`–`5★` quick presets), and live per-night + 5-night Gross / Afzal Service Fee / Net Partner Payout breakdown.
   - **Section 3 — Medical, Mobility & Hospitality Amenities:** Interactive clinical & hospitality chips, Select Clinical Essentials / Clear All, custom amenity input + removable tags (**replaces comma-separated text box**).
   - **Section 4 — Photo Gallery & Carousel:** `<AccommodationPhotoUploader uploadEndpoint="/api/v1/accommodations/media" />` (**replaces URL inputs & 3-row textarea**).
   - **Section 5 — 24/7 Concierge Desk & Recovery Overview:** International `<PhoneInput>` initialized with `parseInternationalPhone(hotel.contactPhone, COUNTRY_CODES)`, `contactEmail`, and `description` with character counter (`0 / 5000`).
   - **Section 6 — Directory Visibility:** Active Partner vs. Inactive Draft radio cards (**previously missing in modal**).
5. Right sticky sidebar:
   - Live `<HotelDirectoryPreviewCard>` with interactive `<AccommodationGalleryCarousel variant="card" />` showing all uploaded photos live!
   - Onboarding / Listing Readiness Checklist (including gallery count & hospital link status).
   - Save button (`Save Hotel Changes` in edit mode / `Register Partner Hotel` in create mode) + `Discard Changes` (resets to loaded snapshot) + `Cancel` link.
6. Commercial change protection: In `edit` mode, when `nightlyRateUsd`, `commissionPercent`, or `isActive` changed from the loaded snapshot, gate `PUT /api/v1/accommodations` behind `<ConfirmDialog>` showing before → after diff (e.g. `$140 → $155`, `15% → 12%`, `Active → Inactive`). Otherwise save immediately.
7. Cleanup unsaved session uploads if user discards changes.

- [ ] **Step 2: Create `src/app/(admin)/admin/accommodations/[id]/edit/page.tsx` (Next.js 16 async `params`)**

```tsx
import { PartnerHotelForm } from '@/components/accommodations/PartnerHotelForm';

export default async function AdminEditPartnerHotelPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PartnerHotelForm mode="edit" hotelId={id} />;
}
```

- [ ] **Step 3: Update `PartnerHotelCreateForm.tsx` and `src/app/(admin)/admin/layout.tsx`**

- Convert `PartnerHotelCreateForm.tsx` to export `<PartnerHotelForm mode="create" />`.
- In `src/app/(admin)/admin/layout.tsx`, add before/after the `create` check:
  ```ts
  if (pathname.startsWith('/admin/accommodations/') && pathname.endsWith('/edit')) {
    return t('breadcrumbs.editAccommodation');
  }
  ```

- [ ] **Step 4: Lint modified and created files**

Run: `npx eslint src/components/accommodations/PartnerHotelForm.tsx src/components/accommodations/PartnerHotelCreateForm.tsx "src/app/(admin)/admin/accommodations/[id]/edit/page.tsx" "src/app/(admin)/admin/layout.tsx"`
Expected: 0 errors, 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add src/components/accommodations/PartnerHotelForm.tsx src/components/accommodations/PartnerHotelCreateForm.tsx "src/app/(admin)/admin/accommodations/[id]/edit/page.tsx" "src/app/(admin)/admin/layout.tsx"
git commit -m "feat(accommodations): add dedicated admin partner hotel edit page with full feature parity"
```

---

### Task 6: Integrate Carousels, Dedicated Edit Link & Photo Uploader Across All Portals

**Files:**
- Modify: `src/components/accommodations/HotelDirectoryPreviewCard.tsx`
- Modify: `src/components/accommodations/PartnerAccommodationsWorkspace.tsx`
- Modify: `src/app/(hotel)/hotel/property/page.tsx`
- Modify: `src/app/(patient)/patient/accommodations/page.tsx`
- Modify: `src/app/(patient)/patient/accommodations/[id]/page.tsx`

- [ ] **Step 1: Upgrade `HotelDirectoryPreviewCard.tsx` to render gallery carousel**

Accept `images?: string[]` (falling back to `coverImageUrl ? [coverImageUrl] : []`) and replace the static single `<img>` banner with `<AccommodationGalleryCarousel variant="card" images={resolvedImages} altPrefix={displayTitle} fallbackImageUrl={DEFAULT_HOTEL_COVER_IMAGE} overlays={...badges} />`.

- [ ] **Step 2: Upgrade `PartnerAccommodationsWorkspace.tsx` (Admin & Manager Directory)**

1. Replace the static `backgroundImage` banner on every hotel card with `<AccommodationGalleryCarousel variant="card" images={imageList} altPrefix={hotel.name} fallbackImageUrl={DEFAULT_HOTEL_COVER_IMAGE} overlays={...} />`.
2. Replace the Admin `Edit` `<Button onClick={() => openEditModal(hotel)}>` with a styled `<Link href={`/admin/accommodations/${hotel.id}/edit`}>` meeting `min-h-[44px]` height.
3. Delete all obsolete hotel edit modal state (`isHotelModalOpen`, `editingHotel`, `isSavingHotel`, `formData`, `EMPTY_HOTEL_FORM`, `openEditModal`, `handleSaveHotel`, `executeSaveHotel`, `SAVE_HOTEL` confirm branch, unused `useId` hooks, and the `<Modal>` JSX block). Keep the Booking Stay Edit modal and Deactivate/Reactivate quick action intact.

- [ ] **Step 3: Upgrade Hotel Partner Property Portal (`src/app/(hotel)/hotel/property/page.tsx`)**

1. Replace the URL input (`addPhotoUrl`), curated sample URL buttons, and manual thumbnail grid with `<AccommodationPhotoUploader images={images} onChange={setImages} uploadEndpoint="/api/v1/hotel/property/media" propertyName={property.name} />`.
2. Pass `images={images}` to `<HotelDirectoryPreviewCard>` so hotel staff preview the live carousel.

- [ ] **Step 4: Upgrade Patient Accommodations Directory & Detail Pages**

1. In `src/app/(patient)/patient/accommodations/page.tsx`, replace the single `imageList[0]` card banner with `<AccommodationGalleryCarousel variant="card" images={imageList} altPrefix={hotel.name} fallbackImageUrl={DEFAULT_IMAGE_URL} overlays={...star & distance badges} />`.
2. In `src/app/(patient)/patient/accommodations/[id]/page.tsx`, replace the manual `activeImageIndex` image/side-button layout with `<AccommodationGalleryCarousel variant="hero" images={images} altPrefix={hotel.name} priorityFirstImage showCounter showThumbnails overlays={...accredited badge} />`.

- [ ] **Step 5: Lint all updated portal files**

Run: `npx eslint src/components/accommodations/HotelDirectoryPreviewCard.tsx src/components/accommodations/PartnerAccommodationsWorkspace.tsx "src/app/(hotel)/hotel/property/page.tsx" "src/app/(patient)/patient/accommodations/page.tsx" "src/app/(patient)/patient/accommodations/[id]/page.tsx"`
Expected: 0 errors, 0 warnings.

- [ ] **Step 6: Commit**

```bash
git add src/components/accommodations/HotelDirectoryPreviewCard.tsx src/components/accommodations/PartnerAccommodationsWorkspace.tsx "src/app/(hotel)/hotel/property/page.tsx" "src/app/(patient)/patient/accommodations/page.tsx" "src/app/(patient)/patient/accommodations/[id]/page.tsx"
git commit -m "feat(accommodations): wire gallery carousels, direct uploads, and dedicated edit links across all portals"
```

---

### Task 7: Internationalization (`en`, `uz`, `ru`) & Full Verification Gate

**Files:**
- Modify: `src/messages/en/admin.json`, `src/messages/uz/admin.json`, `src/messages/ru/admin.json`
- Modify: `src/messages/en/clinical.json`, `src/messages/uz/clinical.json`, `src/messages/ru/clinical.json`
- Modify: `src/messages/en/portals.json`, `src/messages/uz/portals.json`, `src/messages/ru/portals.json`
- Modify: `src/messages/en/patient.json`, `src/messages/uz/patient.json`, `src/messages/ru/patient.json`

- [ ] **Step 1: Add all new i18n keys cleanly across `en`, `uz`, and `ru`**

Keys to add in all 3 locales:
- `admin.layout.breadcrumbs.editAccommodation` ("Edit Partner Hotel" / Uzbek / Russian)
- `clinical.accommodations.editPage.*` (title, subtitle, notFoundTitle, notFoundDesc, operationalContext labels: historicalStays, portalStaffCount, noPortalStaff, saveChangesBtn, savingChangesBtn, discardChangesBtn, commercialConfirmTitle, commercialConfirmMsg, successToast)
- `clinical.accommodations.uploader.*` (dropzoneTitle, dropzoneSubtitle, selectFilesBtn, uploadingLabel, formatsHint, maxCountHint, photoCount, movePrevAria, moveNextAria, setCoverBtn, coverBadge, removePhotoAria, invalidTypeError, fileTooLargeError, maxFilesError, uploadFailedError, liveCarouselPreviewLabel)
- `clinical.accommodations.carousel.*` (carouselAria, slidesGroupAria, previousSlide, nextSlide, chooseSlideAria, slideOf, goToSlide, emptyGallery)

- [ ] **Step 2: Validate JSON integrity & key parity across all 3 locales**

Run a Node verification script confirming `en`, `uz`, and `ru` JSON files parse cleanly and contain every newly added key with zero missing translations.

- [ ] **Step 3: Run complete verification suite**

Run:
```bash
npm test
npx eslint src/lib/services/accommodation-media.service.ts src/lib/services/accommodations.service.ts src/lib/validation/hotel-form.ts src/components/accommodations src/app/api/v1/accommodations src/app/api/v1/hotel/property/media "src/app/(admin)/admin/accommodations" "src/app/(admin)/admin/layout.tsx" "src/app/(hotel)/hotel/property/page.tsx" "src/app/(patient)/patient/accommodations" src/proxy.ts
npm run build
```
Expected: All unit tests PASS, 0 ESLint errors/warnings, Next.js production build succeeds cleanly.

- [ ] **Step 4: Commit**

```bash
git add src/messages
git commit -m "feat(i18n): add en, uz, ru translations for accommodation edit page, photo uploader, and carousel"
```

---

## Self-Review Checklist
1. **Spec coverage:**
   - Dedicated edit page with all missing functionalities (`nearHospitalId`, `isActive`, commercial calculator, categorized amenities, `PhoneInput`, live preview, readiness checklist, operational summary, unsaved guard, commercial-change confirmation): Covered by Task 5 + Task 6.
   - Replace media/picture URL links with file upload option across Admin Create, Admin Edit, and Hotel Partner Property: Covered by Tasks 1, 2, 4, 5, 6.
   - Accommodation gallery carousels across Admin/Manager directory, Live Preview card, Photo Uploader, Patient directory, and Patient detail page: Covered by Tasks 3, 4, 5, 6.
   - VPS deployment persistence on `neutara.tech` (`storage/uploads/accommodations/`): Covered by Tasks 1 & 2.
2. **Placeholder scan:** Zero TBDs or vague instructions; every file path, endpoint, interface signature, CSS rule, and verification command is explicit.
3. **Type consistency:** `AccommodationGalleryCarouselProps`, `AccommodationPhotoUploaderProps`, `PartnerHotelForm` props, and `accommodation-media.service.ts` exports match verbatim across all tasks.

