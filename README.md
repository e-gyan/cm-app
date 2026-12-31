# Children's Ministry Directorate Platform

[![Version](https://img.shields.io/badge/version-1.26.4-indigo.svg)](src/version.ts)
[![Release](https://img.shields.io/badge/release-Python%20FastAPI%20Sidecar%20%2B%20Shards-emerald.svg)](src/version.ts)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](tsconfig.json)
[![React](https://img.shields.io/badge/React-19-cyan.svg)](package.json)

Enterprise platform for Children's Ministry attendance, pastoral care, outreach, analytics, and multi-tier reporting.

---

## 1. System Architecture

The application uses a local-first, cloud-synchronized architecture designed for zero-latency operations online and offline.

- **Frontend**: React 19, TypeScript 5.8, Tailwind CSS with Apple HIG typography (`SF Pro Display` / `SF Pro Text` / `Inter`) and frosted glass surfaces, route-level `React.lazy()` code-splitting with hover/touch prefetching, Vite vendor `manualChunks` (`vite.config.ts`), Lucide icons, and Recharts.
- **Christian Festive Seasons Engine**: Configurable under **Settings → Theme Colors** (`src/lib/festiveSeasons.ts`), automatically theming Login, headers, and subtle ambient visuals for Christmas (Dec 1–31), New Year, Easter (computed dynamically), Pentecost, and Harvest and Thanksgiving with custom date ranges, greetings, and manual overrides.
- **Runtime and Bundler**: Node.js, Express 5 (`server.ts`), Vite 6, esbuild, and an optional Python FastAPI compute sidecar (`python-service/main.py` proxied via `/api/py/*`) for seasonal Holt-Winters attendance forecasting, styled multi-sheet Excel (`.xlsx`) exports, server-side PDF certificates, and optional `rembg` portrait cutout with automatic local fallback.
- **Data Layer**: Partitioned Cloud Firestore Shard Architecture (`appShards/*` via `src/services/firestoreShards.ts`: splitting `settings`, `members_0..N`, `attendance_YYYY`, `outreach`, `finances_YYYY`, `notifications`, and `manifest` with strictly monotonic timestamps, dirty-only writes, post-commit watermarks, safe legacy `appData/main` mirroring under 850 KB, manifest delta realtime sync, automatic zero-downtime migration, and graceful fallback) paired with an in-memory and `localStorage` cache (`getInstantData()`), a lock-protected serialized write queue (`commitLocalAndSync` / `flushPendingWrites`) with in-flight snapshot protection and 4-second auto-retry, truthful live sync status indicators, and an offline write queue (`cm_offline_pending_writes`).
- **Media Storage**: Firebase Cloud Storage (`members/photos/{id}.webp`) with a Firestore collection fallback (`memberPhotos/{id}`).
- **AI Processing**: Background Web Worker (`src/workers/cutoutWorker.ts`) for `@imgly/background-removal` portrait isolation, Google GenAI (`@google/genai`) for executive insights and Zero-PII pastoral message template variations (`/api/draft-pastoral-message`), and an offline-capable Early-Warning Retention Radar (`src/services/retentionRadarService.ts`) across Dashboard and Outreach Hub.
- **Progressive Web App (PWA)**: Installable on Android and iOS via `public/manifest.json` and `public/sw.js` with minimalist sanctuary emblem icons, mobile-fitted foreground, background, and offline notification alerts via Service Worker, safe-area in-app banners, and haptic feedback.
- **Church Direct Access Links**: Admins can configure constant per-church URLs (`/?link=<slug>`) in Settings (under the tabbed **Components and Attendance** switcher) with Branch/Zone/All Branches scope, granular subcomponent selection, and a default strict component-only mode that displays only the chosen component and subcomponents regardless of user rights.
- **Guided Year-End Awards and Dynamic Certificate Studio**: Located under **Reports → Year-End Awards** (`src/components/YearEndAwardsStudio.tsx`, `src/services/awardsEngine.ts`, `src/services/certificateRenderer.ts`, `src/components/CertificateDesignerPanel.tsx`) and **Settings → Components and Attendance → Certificate Studio**, combining a globally synchronized category catalog (`awardCategoryCatalog`, editable by Admins, Zonal Heads, and Branch Coordinators with smart description-based theme apportionment, drag-and-drop theme moving, and Sanctuary Steward Award), data-guided annual rankings, **Yet to Award** vs. **Awarded** filtering, Firestore persistence, multi-child household certificate formatting (`Ama, Kofi, and Yaa Osei`), category-plus-description certificate printing, MC script copy, CSV export, and a per-category Dynamic Certificate Designer.
- **Cross-Component Coherence and Instant Persistence (`src/services/coherenceEngine.ts`, `src/services/storageService.ts`)**: Synchronizes every component mutation at 0ms local latency with coalesced background Firestore sync, automatically rebalances children when shepherds are archived, propagates permission and organizational changes across all views live, and enforces rights-aware visibility for existing and newly added modules.
- **2027 Human-Intelligent Ministry Care (`src/services/humanIntelligenceService.ts`, `src/components/HumanIntelligenceHubCards.tsx`)**: Context-configurable under **Settings → Components and Attendance → Human Intelligence**, providing a Sunday Morning Shepherd Brief, Whole-Child Spiritual Journey Timeline with private safeguarding and pastoral notes, Shepherd Care and Burnout Guard, Secure Parent Pick-Up Pass codes, Smart Paste Voice Dictation, Weekly Parent Snapshot sharing, Warm Transition Handoff Cards, an Ask CMD zero-PII natural-language copilot, and a Year-Over-Year Discipleship Funnel.
- **Guided App Logo Replacer (`src/components/AppLogoSlot.tsx`)**: Managed under **Settings → Theme Colors** with 512×512 sizing guidance, automatic Fit/Fill square optimization, presets, and live propagation across Login, Sidebar, Mobile Header, and Direct Access Links.

```text
├── public/
│   ├── manifest.json                      # PWA manifest for Android and iOS
│   ├── sw.js                              # Service worker for offline cache and alerts
│   ├── icon-192.svg                       # App icon (192x192)
│   └── icon-512.svg                       # App icon (512x512)
│
├── server/
│   ├── app.ts                             # Express server and static asset delivery
│   ├── config/gemini.ts                   # Google GenAI configuration
│   └── middleware/security.ts             # HTTP security headers and validation
│
├── src/
│   ├── components/
│   │   ├── Dashboard.tsx                  # KPI summary, trends, and targets
│   │   ├── AttendanceTaker.tsx            # Check-in, Smart Paste, and First Timer capture
│   │   ├── MembersList.tsx                # People directory, bulk actions, and history
│   │   ├── OutreachHub.tsx                # Visits, calls, prayer logs, and tracking
│   │   ├── AnalyticsHub.tsx               # Demographics, retention, and projections
│   │   ├── Finances.tsx                   # Weekly income and expenditure ledger
│   │   ├── ReportExport.tsx               # WhatsApp reports, Dynamic Builder, and Due Soon
│   │   ├── ShepherdAllocationManager.tsx  # Pastoral cohort balancing and family linking
│   │   ├── PhotoStudioModal.tsx           # Portrait capture and background isolation
│   │   ├── AppSuiteSwitcher.tsx           # Cross-app launcher and switcher
│   │   ├── ChangelogModal.tsx             # Release history modal
│   │   ├── Settings.tsx                   # System policies, permissions, and alerts
│   │   └── Login.tsx                      # Passcode and offline-ready authentication
│   │
│   ├── config/
│   │   └── suiteApps.ts                   # Deployed ministry application registry
│   │
│   ├── lib/
│   │   ├── permissions.ts                 # Role-Based Access Control (RBAC) engine
│   │   ├── teacherDivision.ts             # Shepherd allocation and household clustering
│   │   ├── dateUtils.ts                   # Date and service schedule utilities
│   │   └── theme.ts                       # Dynamic church color palettes
│   │
│   ├── services/
│   │   ├── storageService.ts              # Firestore sync, offline queue, and attendance engine
│   │   ├── firebase.ts                    # Firebase SDK initialization
│   │   └── securityService.ts             # Input sanitization and SHA-256 hashing
│   │
│   ├── workers/
│   │   └── cutoutWorker.ts                # Isolated Web Worker for portrait segmentation
│   │
│   ├── constants.ts                       # Feature registry and default settings
│   ├── types.ts                           # Core TypeScript interfaces and enums
│   └── version.ts                         # Semantic Versioning metadata and changelog
```

---

## 2. Core Components and Workflows

### Dashboard (`Dashboard.tsx`)
- Displays total membership, retention rate, latest attendance, week-over-week change, and goal progress.
- Enforces a Sunday pending state so unrecorded Sunday sessions display `0 (Pending)` rather than prior-week figures.

### Attendance Taker (`AttendanceTaker.tsx`)
- **Service Intelligence and Wednesday LC Venues**: Supports Sunday services (`Joy`, `Enlargement`, `Special`), Wednesday shepherd meetings (`LC Live`) with a tap-triggered LC Venue pop-up modal when selecting a shepherd (first-time venue entry, saved dropdown and quick-pick chips, and multi-venue shepherd tagging that automatically aggregates venue counts into Branch Coordinator reports), plus custom event days.
- **Smart Paste**: Recognizes church headings (`I`, `K`, `LJ`, `UJ Church Attendance`) and category headings (`Members`, `FNFs`, `First Timers`, `Teachers`), routes attendees to their detected church and role, and automatically ignores names already marked for that day while showing their existence.
- **Sunday Attendance Auto-Prefill**: Automatically pre-populates unmarked Sunday rosters based on configurable lookback periods (**Weeks**, **Months**, **Quarter**, or **Yearly**) and minimum Sunday appearances set in Settings, with a one-tap clear banner and strict protection for saved records.
- **First Timer Capture and Automation**: Records Name, Gender, Parent Contact, and Location; automatically promotes First Timers to `FNF` on their second attendance.
- **Status-Scoped Save Counter**: Displays the exact attendance count for the active status filter and total attendance when viewing all statuses.

### People Hub (`MembersList.tsx`)
- **First-Record Yearly Attendance**: Calculates each child's yearly attendance from their first attended session of the year while pausing un-attended sessions during configured vacation windows.
- **Interactive Attendance History and Multi-Period Vacations**: Enumerates every calendar Sunday per month since a child's first recorded attendance (showing exact Present, Absent such as `0/5`, and Vacation counts with accurate yearly totals), supports recording multiple excused vacation date ranges per child with yearly history (Active, Upcoming, Previous), and pauses expected attendance during each excused window.
- **Automated Status and Role Progression**: Automatically enforces configurable First Timer (`Not Active` initially, `2` attendances to `FNF Active`, `5` missed Sundays to `Inconsistent`), FNF (`5` Sundays to `Active`, `10` attendances to `Member Active`), and Member (`8` missed Sundays to `Inconsistent`, `15` missed Sundays to `Not Active`) transitions while respecting all excused vacation periods.
- **Desktop Unified Row Actions and Multi-Selection Bulk Operations**: Desktop People Hub rows consolidate Edit, Attendance History, Spiritual Journey, Transfer, Vacation, Archive, Restore, and Delete into one clean **Actions** popover button; also supports Select All, per-card checkboxes on mobile, and a viewport-anchored sliding bulk action bar for bulk registration, role and status modification, gender assignment, branch assignment, and 0ms archiving, restoring, or deletion.
- **Ministerial Shepherd Role Categories and Yearless Shepherd Birthdays**: Supports `Pastor`, `Rev.`, and `Bishop` in the Shepherd Role Category (`MemberType`) across People Hub, Bulk Modify, Attendance, Dashboard, Analytics, Outreach, Shepherd Allocation, and Reports (prefixing titles while keeping login title-free), and lets shepherds record birthdays with Day (DD) and Month only without requiring a year.
- **Incomplete Child Profile Alerts**: Detects children missing DOB, Parent Contact, or Gender, displaying a summary alert bar, a one-tap **Filter Incomplete** toggle, and clickable missing-field badges that open the profile editor.
- **Bidirectional Multi-Link Household Picker, Shared Family Sync, and Focus-Triggered GPS**: Editing any linked sibling can add another child (merging existing sibling groups transitively), unlink a sibling cleanly, rename or clear the family name, or update shared family fields (Parent Contact, Address, and GPS Coordinates) and have every change reflect automatically across all linked siblings on both ends; engaging the GPS field requests location permission to capture exact coordinates automatically.
- **Same-Day Transfer Reconciliation, Lossless Archive Preservation, Pre-Restore Review, and UJ-to-Teens Graduation**: Moving a marked child to another church transfers their same-day attendance record automatically; archiving a child (single, bulk, or UJ-to-Teens graduation) freezes a complete `archivedSnapshot` and keeps every detail intact (prior status, church, branch, assigned shepherd, household and sibling links, photo, DOB, parent contact, address, GPS, vacation periods, care notes, promotion history, and attendance history); restoring single or bulk archived profiles opens a **Review and Restore Profile** modal displaying all preserved details and compatibility checks before returning the child cleanly to People Hub.

### Outreach Hub (`OutreachHub.tsx`)
- **Visitation and Calls**: Generates and tracks weekly visit and phone follow-up schedules across allocated `Member` children.
- **Prayer Wall and Accounting**: Schedules weekday intercession slots manually via **Generate This Week**, provides an optional **Auto-Generate: ON/OFF** toggle (disabled by default and saved to Firestore), records prayer duration in minutes, and syncs totals to Firestore.
- **Connect Directory**: Provides one-tap phone and WhatsApp follow-up actions for assigned cohorts, including First Timers and FNFs explicitly assigned to a shepherd.

### Reports and Insights (`ReportExport.tsx`)
- **Role-Based WhatsApp Reports**: Generates formatted reports for Shepherds, Branch Coordinators (Mega Center template), Zonal Heads, and Directorate Heads. Formats First Timers as `Name (Gender | Parent Contact | Location)`.
- **Dynamic Builder**: Bundles live system metrics across Day, Week, This Month, Quarter, Year, or Custom date ranges with Summary and Detailed modes.
- **Due Soon and Attendance Watch**: Identifies children within 3 months of each church unit's configured age range (default `I to K` at 2, `K to LJ` at 6, `LJ to UJ` at 9, `UJ to Teens` at 13 — editable in Settings) and members below 50% attendance.
- **Shepherd Division**: Displays balanced member allocations scoped by role and church.

### Settings and Configuration (`Settings.tsx`)
- **Components and Attendance**: Configures Role Categories (add, edit, enable, disable, or delete shepherd and member categories with optional report title prefixes), FNF grouping, annual attendance days, Sunday Attendance Auto-Prefill (Weeks, Months, Quarter, Yearly), Status and Role Progression Rules (with **Apply Rules Now**), badge counters, and PWA notification schedules.
- **Shepherd Allocations (`ShepherdAllocationManager.tsx`)**: Redesigned pastoral allocation workspace with coverage progress bar, per-shepherd capacity meters, load status filters (`All`, `High`, `Balanced`, `Open`), responsive Transfer and Bulk Actions card controls, visible mobile Link Family pills, and side-by-side direct transfer mode.
- **Church Units and Age Ranges**: Add, edit, or remove church units and configure each unit's display name, min/max age range, and next-church transition target, updating promotion badges, Due Soon reports, and automated alerts live.
- **Organization Structure and Role-Scoped Isolation**: Manages directorates, zones, branches, and per-branch church units with live cascading updates, canonical scope matching for Zonal Heads (entire zone and all its branches), Branch Coordinators (assigned branch), and Admins (branch, zone, or full directorate), and strict isolation so empty locations never display records from other branches or zones.
- **Interactive Demo Route (`/demo`)**: Visiting `/demo` (or `?demo=1`) launches a self-contained sandbox with realistic sample data, automatic sign-in, a live role switcher (`Admin`, `Zonal Head`, `Branch Coord`, `Shepherd`), and one-click Reset without reading from or writing to the live database.
- **RBAC and Theme Palettes**: Configures granular module and subfeature role permissions persisted to Firestore (`settings.permissions`), synced immediately on login and enforced across all navigation tabs and actions, alongside dynamic church color palettes.

### Ministry App Suite Switcher (`AppSuiteSwitcher.tsx`)
- Provides a 9-dot header switcher and launcher view to move between **Children's Ministry Attendance**, **Watchman**, and **Save N Know** inside one workspace.

---

## 3. Version Control Standard

The platform follows **Semantic Versioning (`MAJOR.MINOR.PATCH`)** in [`src/version.ts`](src/version.ts) and [`package.json`](package.json):

- **MAJOR**: Breaking architectural or database schema changes.
- **MINOR**: New feature modules or workflow expansions.
- **PATCH**: Bug fixes, UI refinements, and documentation updates.

### Release Checklist
1. Increment `APP_VERSION`, `APP_RELEASE_NAME`, and `APP_BUILD_DATE` in [`src/version.ts`](src/version.ts).
2. Add a concise release entry to `CHANGELOG` in [`src/version.ts`](src/version.ts) using `and` instead of `&`.
3. Sync `"version"` in [`package.json`](package.json) and the version badge in [`README.md`](README.md).
4. Run `npm run lint` to verify zero TypeScript errors.

---

## 4. Security, PII Protection, and Reliability Standards

- **Client PII Hygiene**: Purges all cached member PII (`localStorage`, `sessionStorage`, offline queue, and in-memory state) on logout and after 30 minutes of inactivity on shared devices; strips `passcode` fields before storing user sessions; erases portrait images from both Cloud Storage and Firestore (`memberPhotos`) on permanent deletion; omits raw street addresses and GPS coordinates from division CSV exports by default.
- **Backend Hardening (`server/middleware/security.ts` and `server/routes/api.ts`)**: Enforces OWASP HTTP headers (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*`), sliding-window IP rate limiting on API, AI, and Auth routes, strict same-origin / `ALLOWED_ORIGINS` CORS checks, HMAC-signed `HttpOnly; SameSite=Strict` session cookies, and automatic server-side Zero-PII scrubbing (phones, emails, GPS) before any prompt is sent to Gemini.
- **Database and Storage Security Rules (`firestore.rules` and `storage.rules`)**: Default-deny Firestore and Cloud Storage rules enforcing authentication, Firebase Auth custom-claim RBAC (`role`, `branchId`, `zoneId`), branch-scoped collection isolation, schema/size validation for minors' profiles, immutable append-only `auditLogs`, 2 MB portrait caps, and 4 MB EXIF-stripped original photo caps. Deploy rules via `firebase deploy --only firestore:rules,storage`.
- **Google Drive Original Photo Archive (`server/services/googleDriveService.ts`)**: Dual-stores EXIF/GPS-stripped original captures in the database and `Drive\church-related\Church Attendance App Pictures\` (`Shepherds\` and `Children\{I|K|LJ|UJ}\`), strictly preserving existing Drive images, enforcing HMAC-signed session auth, magic-byte validation, private-only permissions, optional PII-minimized filenames, and zero-PII server logs.

- **Authentication**: SHA-256 passcode hashing with constant-time verification and offline credential caching.
- **Input Sanitization**: All user inputs are sanitized in [`securityService.ts`](src/services/securityService.ts) to prevent XSS.
- **Offline Resilience**: Actions performed offline are stored locally and flushed automatically to Firestore upon reconnection.
- **Role Enforcement**: Every view and subfeature validates user permissions via `hasRoleFeature` and `hasRoleSubfeature`.

---

## 5. Local Development and Deployment

### Prerequisites
- Node.js 20+ and npm 9+

### Setup
```bash
npm install
```

Configure `.env` in the project root:
```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_DATABASE_ID=...
GEMINI_API_KEY=...
SESSION_SECRET=...
ALLOWED_ORIGINS=...
# Optional server-side Google Drive original photo archive
GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON=...
GOOGLE_DRIVE_ROOT_FOLDER_ID=1GZEJe1qr4wjy9CPjwp536F4XcBiXSHPg
```

### Commands
```bash
# Start development server (http://localhost:3000)
npm run dev

# Run TypeScript type check
npm run lint

# Build production bundle
npm run build

# Start production server
npm start
```

### Render Production Settings
- **Build Command**: `npm install --include=dev && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`

---

## License
Internal Children's Ministry Directorate Platform. All rights reserved.
