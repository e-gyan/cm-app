/**
 * Centralized Application Versioning & Release Log
 * Follows Semantic Versioning (SemVer: MAJOR.MINOR.PATCH)
 *
 * Rules for Version Increments:
 * - MAJOR: Breaking architectural shifts, database restructuring, or fundamental workflows.
 * - MINOR: New feature modules (e.g. Photo Studio, Branch Cascade, Notification Engine).
 * - PATCH: Bug fixes, UI adjustments, text-wrapping improvements, performance tuning.
 */

export interface ReleaseLog {
  version: string;
  date: string;
  title: string;
  badge?: string;
  changes: string[];
}

export const APP_VERSION = "1.26.4";
export const APP_RELEASE_NAME = "Full Bidirectional Sibling Sync and Transitive Family Merging";
export const APP_BUILD_DATE = "2026-12-31";

export const CHANGELOG: ReleaseLog[] = [
  {
    version: "1.26.4",
    date: "2026-12-31",
    title: "Full Bidirectional Sibling Sync and Transitive Family Merging",
    badge: "Current Release",
    changes: [
      "Upgraded bidirectional household linking (syncHouseholdLinks) so editing any linked sibling immediately reflects across all connected siblings: adding another child (including merging existing sibling groups transitively), unlinking a child cleanly without dangling household IDs, renaming or clearing Household Name, and syncing updated shared family fields (Parent Contact, Address, and GPS Coordinates) across the whole family.",
      "Updated the Household / Link Siblings picker in People Hub to show existing linked sibling counts in the dropdown, pull in transitive siblings and empty shared family details immediately upon selection, and include a checked-by-default Sync family changes toggle.",
      "Updated Shepherd Allocation family linking (handleLinkAsFamily) to merge both children's existing sibling clusters transitively so every sibling stays synchronized.",
    ],
  },
  {
    version: "1.26.3",
    date: "2026-12-31",
    title: "Unified Desktop Row Actions Menu in People Hub",
    changes: [
      "Consolidated the People Hub desktop table Actions column into a single clean Actions menu button per row that opens a smartly positioned popover with labeled options (Edit Profile, Attendance History, Spiritual Journey, Transfer Church or Branch, Manage Leave / Vacation, Archive Profile, Restore Profile, and Permanently Delete).",
    ],
  },
  {
    version: "1.26.2",
    date: "2026-12-31",
    title: "Lossless Archive Preservation and Full-Detail Restore",
    changes: [
      "Added automatic pre-archive snapshot preservation (archivedSnapshot) across single archive, bulk archive, Teens graduation transfer, and status-based archiving so every child detail (prior status, church, branch, zone, role category, assigned shepherd, household and sibling links, date of birth, gender, parent contact, address, GPS, photo, vacation periods, care notes, promotion history, and attendance history) stays 100% intact.",
      "Protected archived children's household links from being stripped when active siblings' family links are edited, and prevented shepherd archiving from erasing archived children's historical shepherd references.",
      "Enhanced the Pre-Restore Review Modal with a Preserved Details Ready to Restore summary (showing prior status, attendance history count, photo, household siblings, vacation periods, address/GPS, care notes, and promotion records), added Vacation to restored status options, and added Bulk Restore in the Archived tab.",
    ],
  },
  {
    version: "1.26.1",
    date: "2026-12-31",
    title: "Serialized Guaranteed Cloud Persistence and Instant 0ms Sync",
    changes: [
      "Unified every database write through a single strictly serialized, lock-protected commit pipeline (commitLocalAndSync and flushPendingWrites) that updates the UI at 0ms, protects in-flight and queued edits against incoming Firestore snapshots (even under localStorage quota limits), and auto-retries failed writes every 4 seconds without dropping newer changes.",
      "Hardened Partitioned Shard writes (firestoreShards.ts) with strictly monotonic manifest timestamps, post-commit version watermarks, stale bucket cleanup, safe legacy appData/main mirroring under 850 KB, and discriminated load errors so transient network glitches never fall back to stale data.",
      "Fixed multi-branch attendance record collision in saveAttendance, stopped local background writes from wiping unsaved Attendance Taker drafts or Settings/Awards form edits, fixed duplicate attendance deletion and manual cloud sync in Settings, and wired truthful live sync indicators (Saving..., Cloud Synced, Offline Queued, Retrying Save...).",
    ],
  },
  {
    version: "1.26.0",
    date: "2026-12-31",
    title: "Global Cohesive Award Categories, Smart Theme Apportionment, and Drag-and-Drop",
    changes: [
      "Added a globally synchronized award category catalog (settings.awardCategoryCatalog) so Admins, Zonal Heads, and Branch Coordinators can add, edit, move, enable, or delete award categories and descriptions once and see changes reflect immediately across all churches, branches, years, certificates, and Settings -> Certificate Studio.",
      "Added Sanctuary Steward Award under Worship, Talent, and Service for children assisting with post-service cleaning and set-down.",
      "Added smart description-based theme apportionment (suggestAwardThemeGroup) plus an explicit theme picker when adding a new category, along with desktop drag-and-drop and mobile-friendly theme selectors to move any category between themes effortlessly.",
    ],
  },
  {
    version: "1.25.4",
    date: "2026-12-31",
    title: "Certificate Category Description Element and Clean Category-Only Printing",
    changes: [
      "Added a toggleable, reorderable Category Description element right below the Award Category inside Settings -> Certificate Studio and Year-End Awards -> Dynamic Designer (with optional custom description override and live preview).",
      "Cleaned up printed award certificates so they display only the award category and its category description right beneath it (removing internal attendance stats and extra tier tags from certificates).",
    ],
  },
  {
    version: "1.25.3",
    date: "2026-12-31",
    title: "Oxford-Comma Household Formatting on Year-End Award Certificates",
    changes: [
      "Refined Year-End Awards household recipient formatting for 3 or more children to include 'and' before the final first name followed by the surname (e.g. 'Ama, Kofi, and Yaa Osei') across certificates, MC scripts, CSV exports, and award cards.",
    ],
  },
  {
    version: "1.25.2",
    date: "2026-12-31",
    title: "Manual-Only FNF/First Timer Shepherds and Multi-Child Household Certificate Formatting",
    changes: [
      "Preserved manual shepherd assignments on FNFs and First Timers during shepherd allocation rebalancing (never auto-assigned and never overwritten), and fixed clearing/unassigning a shepherd in People Hub so users can freely assign, change, or remove an assigned shepherd anytime.",
      "Updated Year-End Awards household recipient formatting (formatHouseholdAwardRecipientName) so households with 3 or more children print their first names separated by commas followed by their surname(s) across certificates, MC scripts, CSV exports, and award cards.",
    ],
  },
  {
    version: "1.25.1",
    date: "2026-12-31",
    title: "Bidirectional Household Sync, Firestore Login Fix, and Render Sidecar Cold-Start Support",
    changes: [
      "Added atomic bidirectional household linking (syncHouseholdLinks) so attaching a child to one or more children immediately syncs the shared household ID, family name, and visible Linked Siblings badge on every connected child's profile without re-linking from the other side.",
      "Updated firestore.rules to align with cm-app's Name and Passcode login, Direct Access Links, and Google Sign-In while keeping strict schema validation on appData/main and all 7 appShards/* document types.",
      "Extended Python sidecar status wake timeout to 25 seconds (?wake=1) for Render free-tier cold starts and added clear Not Configured vs. Waking/Offline diagnostics in Settings -> Cloud Sync.",
    ],
  },
  {
    version: "1.25.0",
    date: "2026-12-30",
    title: "Phase 3 Compute: Optional Python FastAPI Sidecar for Forecasting, Excel, PDF, and Portrait Cutout",
    changes: [
      "Added a standalone Python FastAPI microservice (python-service/main.py, requirements.txt, requirements-full.txt, Dockerfile) providing Zero-PII damped Holt-Winters seasonal attendance forecasting, styled multi-sheet Excel (.xlsx) workbook export via openpyxl, optional server-side WeasyPrint PDF certificate packs, and optional rembg portrait cutout.",
      "Added authenticated, Zero-PII Express proxy routes (/api/py/status, /api/py/forecast, /api/py/export-excel, /api/py/cutout) in server/routes/api.ts protected by optional X-Py-Service-Key shared secret.",
      "Created pythonBridgeClient.ts and wired live Python Holt-Winters forecasts and Excel (.xlsx) downloads into AnalyticsHub, fast server-side cutout priority (with seamless local Web Worker fallback) into PhotoStudioModal, and a live Python Sidecar Health card into Settings -> Cloud Sync.",
    ],
  },
  {
    version: "1.24.1",
    date: "2026-12-30",
    title: "Wednesday LC Venue Shepherd Tap Pop-Up",
    changes: [
      "Moved Wednesday LC Live venue input and saved venue dropdown into a focused pop-up modal triggered directly when tapping a shepherd's name to record attendance (or tapping their LC Live badge to update their venue), automatically saving new venues for future dropdown selection and Branch Coordinator venue counts.",
    ],
  },
  {
    version: "1.24.0",
    date: "2026-12-30",
    title: "Phase 2 Scalability: Partitioned Firestore Shard Storage and Delta Sync",
    changes: [
      "Built a Partitioned Firestore Shard Storage Engine (firestoreShards.ts) that splits appData/main into bounded domain and yearly shards (appShards/manifest, settings, members_0..N at 200 members per bucket, attendance_YYYY, outreach, finances_YYYY, and notifications) so multi-branch growth never hits Firestore's 1 MB document ceiling.",
      "Upgraded cloud writes in storageService.ts to dirty-only batched shard writes and realtime sync to single-listener manifest delta fetching (fetching only changed shard documents across devices).",
      "Added zero-downtime automatic background migration from legacy appData/main (keeping appData/main intact as a read-only backup) and graceful fallback if updated Firestore rules have not been deployed yet.",
      "Updated firestore.rules with strict per-shard schema validation for appShards/* plus support for LC Venue and pastoral/safeguarding fields.",
      "Added a live Partitioned Cloud Storage Health and Re-Balance dashboard inside Settings -> Cloud Sync showing per-shard KB sizes, 1 MB cap headroom, and one-click shard migration.",
    ],
  },
  {
    version: "1.23.1",
    date: "2026-12-30",
    title: "Phase 1 Performance: Route Code-Splitting, Lazy Modals, and Vendor Chunking",
    changes: [
      "Converted all 8 main application views plus ChangelogModal, PhotoStudioModal, YearEndAwardsStudio, ShepherdAllocationManager, and CertificateDesignerPanel to React.lazy() async chunks with hover and touch prefetching.",
      "Changed startup tab mounting in App.tsx from all 8 views simultaneously to only the active view on initial load, dramatically reducing mobile CPU and memory usage.",
      "Replaced the root Recharts header sparkline with a zero-dependency inline SVG sparkline so Recharts and D3 stay completely off the initial entry chunk.",
      "Configured Vite manualChunks in vite.config.ts to separate long-term cacheable vendor bundles (React, Firebase, Charts, Motion, Icons, Background Removal).",
    ],
  },
  {
    version: "1.23.0",
    date: "2026-12-30",
    title: "Cross-Component Coherence, Pre-Restore Review, Smooth Inputs, and Wednesday LC Venues",
    changes: [
      "Built a centralized Cross-Component Coherence Engine (coherenceEngine.ts) wired into storageService and App.tsx so changes in any component propagate instantaneously at 0ms across all views, rebalance children when shepherds are archived, and enforce live rights-aware capabilities across existing and new features.",
      "Fixed Settings mobile horizontal overflow inside Components and Attendance with min-w-0 grid constraints and a responsive 2-column mobile section switcher, while making General and Component edits save instantly.",
      "Added a Review and Restore Profile modal when restoring archived children or shepherds to inspect and update Church, Branch, Role Category (preventing invisible Not Member states), Status, Assigned Shepherd, DOB, and Parent Contact, and fixed People Hub role filters so all active categories are always visible.",
      "Added SmoothNumberInput and SmoothTextInput across Settings, Certificate Designer, Dashboard, and Branch Coordinator Reports for effortless typing and backspacing, and replaced em-dashes across UI, reports, certificates, and templates with clean punctuation.",
      "Added Wednesday Shepherds LC Venue tracking in Attendance (first-time input, saved dropdown history, multi-venue tagging per shepherd) and automatic LC Venue counting and listing in Branch Coordinator Cell System reports.",
    ],
  },
  {
    version: "1.22.0",
    date: "2026-12-24",
    title: "2027 Human-Intelligent Care, Guided App Logo Studio, and Dynamic Certificate Designer",
    changes: [
      "Added context-configurable 2027 Human-Intelligent Care modules managed under Settings -> Components and Attendance -> Human Intelligence: Sunday Morning Shepherd Brief (birthdays, vacation returns, new First Timers, and warm check-ins), Whole-Child Spiritual Journey Timeline (milestones, private pastoral and safety notes, photo consent, and warm transition handoff card), and Shepherd Care and Burnout Support Guard.",
      "Added Zero-Friction Sunday Operations in Attendance: daily Secure Parent Pick-Up Pass codes (configurable per church, default I and K) and browser Voice Dictation inside Smart Paste Attendance.",
      "Added Weekly Parent Snapshot (custom lesson theme, memory verse, and one-tap WhatsApp copy), Ask CMD zero-PII natural-language local query bar, and Year-Over-Year Discipleship Funnel comparison on the Dashboard.",
      "Added a Guided App Logo Replacer under Settings -> Theme Colors with recommended 512x512 sizing guidance, Fit vs. Fill square optimization, Love Economy and Default presets, multi-size previews, and live sync across Login, Sidebar, Mobile Header, and Direct Links.",
      "Built a Dynamic Certificate Studio in both Settings and Year-End Awards allowing users to choose from 6 border themes, toggle and reorder all 11 certificate elements, customize orientation, paper tone, colors, logo size, headings, and scripture verses globally or per individual award category with live preview.",
    ],
  },
  {
    version: "1.21.0",
    date: "2026-12-24",
    title: "Apple HIG Glass UI, Christian Festive Seasons, and Christmas Joy Certificates",
    changes: [
      "Upgraded global typography and surfaces to an Apple HIG system font stack (SF Pro Display / SF Pro Text / Inter), frosted glass headers, hairline borders, tabular numerals, and soft ambient elevation across the entire app.",
      "Added a configurable Christian Festive Seasons engine (Christmas through Dec 31, New Year, Easter, Pentecost, and Harvest and Thanksgiving) managed under Settings -> Theme Colors, with Auto-by-Date and Manual Override modes, customizable dates and greetings, and seasonal styling on Login and the app shell.",
      "Designed a festive Christmas Joy certificate border (evergreen pine, crimson, warm gold filigree, botanical holly corner garlands, and top ribbon) with a Classic toggle in Year-End Awards.",
    ],
  },
  {
    version: "1.20.2",
    date: "2026-12-21",
    title: "Branch Rename Sync Fix and Custom Certificate Branding",
    changes: [
      "Fixed branch renaming in Settings -> Organization by removing legacy Thesaurus HQ auto-overwrite, cloning organization state immutably, updating branch IDs consistently, and syncing activeBranchId and currentUser live across the app via the branchRenamed event.",
      "Extracted the transparent Love Economy Church logo (public/love-economy-logo.png) and added a Certificate Branding panel in Year-End Awards to switch or upload custom certificate logos, display the exact branch name, select the Leadership signatory, and print each child's Assigned Shepherd name.",
      "Added Yet to Award vs. Awarded category filters, inline editing for all existing award categories and descriptions, explicit yearly Save confirmation, and a responsive Min. Sundays input.",
    ],
  },
  {
    version: "1.20.1",
    date: "2026-12-18",
    title: "Responsive Grouped Awards Category Grid",
    changes: [
      "Replaced the horizontal category strip in Year-End Awards → Assign Winners with group filter pills (Faithfulness, Spiritual, Character, Service, Custom), a responsive wrapping grid on tablet/desktop, and a full-width dropdown on mobile to eliminate overflow.",
    ],
  },
  {
    version: "1.20.0",
    date: "2026-12-18",
    title: "Guided Year-End Awards Studio",
    changes: [
      "Added a deterministic Year-End Awards Ranking Engine (awardsEngine.ts) evaluating vacation-adjusted attendance rates, punctuality, H1-to-H2 improvement, newcomer milestones, linked faithful households, and graduating age transitions.",
      "Built the 3-step Year-End Awards Studio inside Reports (Categories Setup, Guided Winner Assignment with fairness badges and Auto-Fill Top Data Winners, and Ceremony MC Script, CSV Export, and Printable Certificates).",
      "Registered Reports.AWARDS in the permissions registry so Year-End Awards can also be shared via Church Direct Access Links and persisted cleanly across Firestore and offline cache.",
    ],
  },
  {
    version: "1.19.1",
    date: "2026-12-18",
    title: "Render Production Server Hardening and Zero-Vite Runtime",
    changes: [
      "Removed the top-level static Vite import from server/app.ts so the compiled production bundle (dist/server.cjs) has zero runtime dependency on devDependencies.",
      "Added automatic production mode detection for compiled server boots and Render environments, Express trust proxy support, safe Express 5 SPA fallback routing, startup diagnostics, and Node >=20.0.0 engine pinning.",
    ],
  },
  {
    version: "1.19.0",
    date: "2026-12-18",
    title: "Early-Warning Retention Radar and Zero-PII Pastoral Message Drafter",
    changes: [
      "Built an offline-capable Early-Warning Retention Radar across Outreach Hub and Dashboard to flag sudden streak breaks, First Timer drop-off risk, post-vacation non-returns, household sibling co-absences, and approaching inactivity thresholds before children become inconsistent or inactive.",
      "Added a Zero-PII Pastoral Message Drafter modal with Warm, Concise, and Prayerful tones across five ministry scenarios, optional Gemini AI template variations (/api/draft-pastoral-message receiving zero names or phone numbers), local browser placeholder hydration, and one-tap Copy or WhatsApp launch.",
    ],
  },
  {
    version: "1.18.4",
    date: "2026-12-18",
    title: "Admin Shepherd Visibility Guard and Data-Driven Role Filters",
    changes: [
      "Removed Admin and Super Admin accounts from shepherd lists and shepherd dropdowns across People Hub and Attendance unless an Admin is logged into the platform.",
      "Updated Children and Shepherd role filters in People Hub and Attendance to display live counts and automatically hide any role category with zero matching records.",
    ],
  },
  {
    version: "1.18.3",
    date: "2026-12-18",
    title: "Instant Settings Navigation and Strict Component-Only Links",
    changes: [
      "Added a 'Show only selected component and subcomponents regardless of user rights' toggle (enabled by default) when creating or editing Church Direct Access Links, using an isolated link role so only the chosen component and subcomponents appear.",
      "Restructured Components and Attendance in Settings with an instant horizontal section switcher (Attendance Rules, Status Automation, Direct Links, Drive Archive, Notifications, Role Categories, and View All) to eliminate scrolling.",
    ],
  },
  {
    version: "1.18.2",
    date: "2026-12-17",
    title: "Direct Link Branch Scope and Subcomponent Controls",
    changes: [
      "Added Branch and Zone scope selection to Church Direct Access Links (highlighting All Branches, Zone, or specific Branch when All Churches is selected, bounded by the creating user's access rights).",
      "Added granular Subcomponent toggles per component in Settings and enforced them automatically inside credential-free Direct Link sessions via scoped permission overrides.",
    ],
  },
  {
    version: "1.18.1",
    date: "2026-12-17",
    title: "Credential-Free Locked Church Direct Links",
    changes: [
      "Updated Church Direct Access Links (`/?link=<slug>`) to open directly into the single allowed component for the configured church without asking for login credentials.",
      "Locked Direct Link sessions to a standalone single-component shell (hiding sidebar, navigation, church switcher, and other modules), blocking Settings links, and adding instant pause/revoke and slug randomization in Settings.",
    ],
  },
  {
    version: "1.18.0",
    date: "2026-12-17",
    title: "Minimalist Brand Identity, Abstract Login, and Church Direct Links",
    changes: [
      "Redesigned the application logo as an artistic minimalist sanctuary arch and shepherd embrace mark and applied it across PWA icons, favicon, Login, Desktop Sidebar, and Mobile Header.",
      "Replaced the Login screen background with an abstract purpose-driven SVG composition featuring sanctuary arches, ascending growth curves, and warm guiding light.",
      "Added Church Direct Access Links in Settings so admins can create, edit, pause, and copy constant per-church URLs (such as Sunday Attendance) that enforce user role permissions on open.",
    ],
  },
  {
    version: "1.17.0",
    date: "2026-12-17",
    title: "Dynamic Builder Church Birthdays and Secure Drive Photo Archive",
    changes: [
      "Structured Dynamic Builder Birthdays for both shepherds and children per selected date period, grouped cleanly by church with full name and formatted birthdate.",
      "Preserved EXIF-stripped original Photo Studio captures in both the database (Cloud Storage and Firestore fallback) and Google Drive under Drive\\church-related\\Church Attendance App Pictures\\ (Shepherds\\ and Children\\{I|K|LJ|UJ}\\).",
      "Added non-destructive DB-to-Drive photo sync and PII-minimized filename controls in Settings with authenticated session verification, magic-byte validation, private-only Drive writes, and zero-PII server logging.",
    ],
  },
  {
    version: "1.16.1",
    date: "2026-12-12",
    title: "Mobile-Fitted Notification Alerts",
    changes: [
      "Refactored the Notification Bell dropdown on mobile into a full-width inset panel with tap-outside backdrop, safe-area top positioning, close button, and always-visible mark-as-read action.",
      "Fixed foreground mobile and offline alert toasts and People Hub status toasts to fit narrow mobile viewports cleanly without horizontal clipping or animation transform offset.",
    ],
  },
  {
    version: "1.16.0",
    date: "2026-12-12",
    title: "Calendar-Sunday History, Multi-Period Vacations, and Automated Status Rules",
    changes: [
      "Upgraded Attendance History to enumerate every calendar Sunday per month since a child's first recorded attendance (showing exact Present, Absent such as 0/5, and Vacation counts with accurate yearly totals).",
      "Upgraded the Vacation manager to support multiple excused date ranges per child with optional notes and full yearly history (Active Now, Upcoming, Previous) shown in both the Vacation modal and Attendance History.",
      "Added automated Status and Role Progression Rules (First Timer Not Active -> 2nd attendance FNF Active or 5 missed Sundays Inconsistent; FNF 5 Sundays Active and 10 attendances Member Active; Member/FNF 8 missed Sundays Inconsistent and 15 missed Sundays Not Active excluding vacation periods) with a comprehensive Settings policy panel and Apply Rules Now trigger.",
    ],
  },
  {
    version: "1.15.0",
    date: "2026-12-09",
    title: "Enterprise PII Protection, Security Rules, and API Hardening",
    badge: "Previous Release",
    changes: [
      "Phase 1 PII Hygiene: Added complete local PII cache purge on logout, 30-minute shared-device inactivity auto-lock, portrait erasure from Firebase Storage and Firestore on permanent member deletion, passcode stripping from browser storage, PII-free cloud inspection, constant-time passcode verification, and safe CSV export defaults omitting raw addresses and GPS.",
      "Phase 2 Backend Hardening: Added sliding-window rate limiters for API, AI, and Auth routes, strict same-origin/CORS guard, OWASP HTTP security headers (HSTS, Referrer-Policy, Permissions-Policy, no-store API caching), automatic server-side Zero-PII scrubbing before Gemini AI calls, and HMAC-signed HttpOnly session cookie endpoints.",
      "Phase 3 Database Isolation: Authored production-grade firestore.rules (default-deny, custom-claim RBAC, branch/zone scoping, minors' PII schema/size validation, immutable auditLogs) and storage.rules (authenticated 2 MB image-only portrait protection), plus applied non-breaking dependency security patches.",
    ],
  },
  {
    version: "1.14.2",
    date: "2026-12-09",
    title: "Foreground and Offline Mobile Notification Alerts",
    badge: "Previous Release",
    changes: [
      "Upgraded notification alerts to fire on mobile while the app is open, both online and offline, using Service Worker device notifications, gentle haptic vibration, and a live in-app alert banner.",
    ],
  },
  {
    version: "1.14.1",
    date: "2026-12-09",
    title: "Database-Synced Role Permissions and Optional Prayer Wall Auto-Generation",
    badge: "Previous Release",
    changes: [
      "Synced latest database role permissions immediately on login and enforced configured subfeature permissions across People Hub, Attendance, Outreach, Reports, and Settings so every user group sees only their authorized modules and tabs.",
      "Disabled automatic weekly Prayer Wall generation by default for shepherds and added an Auto-Generate ON/OFF toggle right inside Outreach -> Prayer Wall backed by database settings.",
    ],
  },
  {
    version: "1.14.0",
    date: "2026-12-09",
    title: "Interactive /demo Sandbox and Configurable Church Age Ranges",
    badge: "Previous Release",
    changes: [
      "Added a public interactive /demo route (your-domain/demo) powered by an isolated in-memory demo dataset with auto-login, a live Role Switcher (Admin, Zonal Head, Branch Coord, Shepherd), and one-click Reset so you can showcase every feature safely without touching the live Firestore database.",
      "Upgraded Settings -> Church Branches into a full Church Units and Age Ranges manager allowing admins to add, modify, and configure min/max transition ages and next-church progression for existing and new church units, dynamically reflected across People Hub promotions, Due Soon reports, and automated transition alerts.",
    ],
  },
  {
    version: "1.13.5",
    date: "2026-12-09",
    title: "Responsive Shepherd DOB Text Visibility",
    badge: "Previous Release",
    changes: [
      "Refined Shepherd Date of Birth DD and Month selector proportions and contrast so selected values remain fully legible across mobile, tablet, and desktop screens.",
    ],
  },
  {
    version: "1.13.4",
    date: "2026-12-09",
    title: "Shepherd DOB Grid Fix and Children-Only Household Linking",
    badge: "Previous Release",
    changes: [
      "Fixed Shepherd Date of Birth layout so both DD and Month dropdowns render side by side without clipping, and hid the Household / Link Siblings section on the Shepherds tab.",
    ],
  },
  {
    version: "1.13.3",
    date: "2026-12-09",
    title: "Unified Shepherd DOB Field Layout",
    badge: "Previous Release",
    changes: [
      "Refined the Shepherd DOB field in People Hub to keep the concise DOB label with a unified calendar-icon Day (DD) and Month selector bar.",
    ],
  },
  {
    version: "1.13.2",
    date: "2026-12-09",
    title: "Yearless Day and Month Birthday Input for Shepherds",
    badge: "Previous Release",
    changes: [
      "Enabled Day (DD) and Month birthday selectors without requiring a birth year when adding or editing shepherds in People Hub, with full Birthday Week detection and formatting support.",
    ],
  },
  {
    version: "1.13.1",
    date: "2026-12-09",
    title: "Multi-Link Household Picker and Focus-Triggered GPS Capture",
    badge: "Previous Release",
    changes: [
      "Upgraded the Household field when adding or editing a child in People Hub into a two-part picker: select a child category (Member, FNF, First Timer, Not Member, or All) and pick multiple children from that category to link into the same household.",
      "Added focus-triggered browser Geolocation capture to the GPS Coordinates field so engaging the field requests location permission and automatically fills exact coordinates when granted.",
    ],
  },
  {
    version: "1.13.0",
    date: "2026-12-09",
    title: "Role Categories Manager, Absent/Vacation History, Outreach FNF Visibility, and UI Polish",
    badge: "Previous Release",
    changes: [
      "Enhanced Attendance History in People Hub to show exact Absent dates, status filter pills (All, Present, Absent, Vacation), and the child's stored Vacation Period from the database.",
      "Added a Role Categories manager in Settings to add, edit, enable, disable, or delete shepherd and member categories with optional report title prefixes, removed policy numbering from Components and Attendance, and repositioned the Save Changes button cleanly for mobile screens.",
      "Ensured Pastor, Rev., and Bishop titles always appear with full names across all Reports, enabled assigned First Timers and FNFs to appear in their shepherd's Outreach view, removed all star and sparkles icons across the app, and refined Shepherd Allocation card actions and mobile Link Family buttons.",
    ],
  },
  {
    version: "1.12.4",
    date: "2026-12-08",
    title: "Unified All Active Shepherds View",
    badge: "Previous Release",
    changes: [
      "Updated People Hub Shepherds tab so All Active displays all active shepherds together across Shepherd, Pastor, Rev., Bishop, Helper, and Volunteer categories.",
    ],
  },
  {
    version: "1.12.3",
    date: "2026-12-08",
    title: "Role-Based Zone and Branch Oversight Alignment",
    badge: "Previous Release",
    changes: [
      "Fixed initial scope resolution and live user profile syncing so Zonal Heads automatically oversee their entire zone and all its branches, Branch Coordinators oversee their assigned branch without ID/name mismatch, and Admins have full canonical access across their branch, zone, or entire directorate.",
    ],
  },
  {
    version: "1.12.2",
    date: "2026-12-08",
    title: "Global Ministerial Titles, Exact Org Labels, and UJ-to-Teens Archive Transfer",
    badge: "Previous Release",
    changes: [
      "Applied formatMemberDisplayName everywhere across People Hub, Attendance, Outreach, Analytics, Shepherd Allocation, Reports, and navigation headers so Pastor, Rev., and Bishop titles always appear with names (while login stays title-free).",
      "Added getBranchDisplayName and getZoneDisplayName resolvers so exact branch and zone names from Settings Organization Structure display consistently across People Hub, Shepherd Allocation, Transfer modals, and scope headers.",
      "Added a Teens transfer option for UJ Church children in the Transfer modal that records the transition and automatically archives the child's record upon graduation outside Children's Ministry.",
    ],
  },
  {
    version: "1.12.1",
    date: "2026-12-08",
    title: "Ministerial Role Categories for Shepherds",
    badge: "Previous Release",
    changes: [
      "Moved Pastor, Rev., and Bishop from System Role to the Shepherd Role Category (MemberType) across People Hub, Bulk Modify, Attendance, Dashboard, Analytics, Outreach, Shepherd Allocation, and Reports, prefixing titles in People and Reports while keeping login title-free.",
    ],
  },
  {
    version: "1.12.0",
    date: "2026-12-08",
    title: "Ministerial Shepherd Roles and Incomplete Child Profile Alerts",
    badge: "Previous Release",
    changes: [
      "Added Pastor, Rev., and Bishop as shepherd roles across People Hub, RBAC Permissions, Shepherd Allocation, and Reports, automatically prefixing display and report names while keeping login title-free.",
      "Added incomplete child profile detection in People Hub highlighting missing DOB, Parent Contact, and Gender with a summary alert bar, one-tap Filter Incomplete toggle, and clickable missing-field badges that open the profile editor.",
    ],
  },
  {
    version: "1.11.0",
    date: "2026-12-08",
    title: "Org Isolation, Sunday Prefill, Shepherd Redesign, and Mobile Multi-Select",
    badge: "Previous Release",
    changes: [
      "Enforced strict zone and branch data isolation across all modules so switching to an empty zone or branch never leaks records from other locations, with cascading zone and branch updates from Organization Structure settings.",
      "Added configurable Sunday Attendance Auto-Prefill in Settings supporting Weeks, Months, Quarter, and Yearly lookback periods with minimum attendance thresholds and one-tap clear in Attendance.",
      "Redesigned Shepherd Allocation with allocation coverage progress, capacity meters, load status filters (All, High, Balanced, Open), smooth church tabs, and direct transfer shortcuts.",
      "Brought full multi-selection and bulk actions (Select All, card checkboxes, and viewport-anchored sliding bulk action bar) to People Hub on mobile screens.",
    ],
  },
  {
    version: "1.10.0",
    date: "2026-12-03",
    title: "Period-Aware Ensemble Forecasting Model",
    badge: "Previous Release",
    changes: [
      "Upgraded Analytics predictions to a period-adaptive ensemble model combining Holt Damped Double Exponential Smoothing, Exponentially Weighted Ridge Regression, and week-of-month seasonality with confidence scores, prediction ranges, and multi-Sunday trajectories across 2W, 1M, 3M, YTD, and 1Y windows.",
    ],
  },
  {
    version: "1.9.2",
    date: "2026-12-03",
    title: "Smooth Sliding Horizontal Menus and Position Restoration",
    badge: "Previous Release",
    changes: [
      "Added SmoothHorizontalMenu across mobile navigation, Reports, Outreach, Attendance, People Hub, and Settings so horizontal menu bars remember their exact scroll position, gently center the selected option, and support smooth touch, drag-with-momentum, and wheel sliding.",
    ],
  },
  {
    version: "1.9.1",
    date: "2026-12-03",
    title: "Viewport-Focused Modal Portals and Exact State Restoration",
    badge: "Previous Release",
    changes: [
      "Moved all popups and modals into a dedicated viewport-locked ModalPortal with a clean, lightweight backdrop so dialogs always open centered in view without dark overlays or scrolling to the bottom, and restored exact view state and scroll position when navigating back.",
    ],
  },
  {
    version: "1.9.0",
    date: "2026-11-28",
    title: "Church-Scoped Smart Paste, Reactive Birthdays, Sticky Settings and Dynamic Report Modes",
    badge: "Previous Release",
    changes: [
      "Excluded church and category headings from Smart Paste confirmation lists, restricted name suggestions to the detected church, resized mobile attendance controls and modals, enabled instant birthday reactivity across all views, made the Settings menu sticky on scroll, differentiated Summary and Detailed modes in Dynamic Builder, and standardized copy to use 'and'.",
    ],
  },
  {
    version: "1.8.9",
    date: "2026-11-28",
    title: "Fluid Motion Engine, Dynamic Theme Accents and Visual Flow",
    badge: "Previous Release",
    changes: [
      "Added a full CSS motion and micro-interaction engine in index.html, expanded dynamic church color palettes (including Royal and Coral) with live PWA status-bar theming, and enabled smooth view transitions across all modules.",
    ],
  },
  {
    version: "1.8.8",
    date: "2026-11-28",
    title: "Render Production Runtime Config and Asset Cache Fix",
    badge: "Previous Release",
    changes: [
      "Resolved the Render white-screen issue by adding an encoded runtime Firebase config fallback when .env is excluded from Git, dynamic Render PORT binding, and service worker navigation cache invalidation.",
    ],
  },
  {
    version: "1.8.7",
    date: "2026-11-28",
    title: "Structured Smart Paste Headings and GitHub Secret Protection",
    badge: "Previous Release",
    changes: [
      "Excluded .env files from Git tracking to protect API keys on GitHub while keeping local and production runtime access, and upgraded Smart Paste to recognize church and role headings (I, K, LJ, UJ, Members, FNFs, First Timers, Teachers) and ignore already-marked attendees.",
    ],
  },
  {
    version: "1.8.6",
    date: "2026-11-28",
    title: "Enterprise Documentation and Copy Standards",
    badge: "Previous Release",
    changes: [
      "Published enterprise README documentation covering architecture, components, security, and versioning standards while replacing ampersands with 'and'.",
    ],
  },
  {
    version: "1.8.5",
    date: "2026-11-17",
    title: "Dynamic Builder Date Ranges, Detail Modes and Top Consistency",
    badge: "Previous Release",
    changes: [
      "Enhanced Dynamic Builder with Day, Week, This Month, Quarter, Year, and Custom date ranges, Summary vs. Detailed modes, Top Consistent tracking, and concise non-repetitive labels.",
    ],
  },
  {
    version: "1.8.4",
    date: "2026-11-17",
    title: "Dynamic Report Builder & Live Activity Bundler",
    badge: "Previous Release",
    changes: [
      "Added an intelligent Dynamic Builder tab in Reports to toggle and bundle live system data across attendance, first timers, outreach, prayer, transitions, behind-attendance members, excused breaks, divisions, birthdays, and profile audits.",
    ],
  },
  {
    version: "1.8.3",
    date: "2026-11-17",
    title: "Concise Settings Copy, Login Logo, Church-Wide Due Soon & Full Attendance History",
    badge: "Previous Release",
    changes: [
      "Simplified all Settings statements to be clear and brief, updated the Login screen to display the new logo, allowed all shepherds within a church to view their church's full Due Soon records, and updated Attendance History 'All' to show all sessions from the child's first record.",
    ],
  },
  {
    version: "1.8.2",
    date: "2026-11-17",
    title: "Attendance Accuracy, Same-Day Transfer Sync, Shepherd Scoping & Bulk Role/Status",
    badge: "Previous Release",
    changes: [
      "Anchored yearly attendance counts strictly to each child's first attended session, added clickable monthly history filters, enabled bulk role/status updates, synced same-day church transfers in attendance, updated Save Attendance counts per active status filter, scoped Due Soon & Shepherd Division views for shepherds with behind-attendance tracking, and refined First Timer report formatting.",
    ],
  },
  {
    version: "1.8.1",
    date: "2026-11-16",
    title: "Ministry App Suite Switcher & Launcher",
    badge: "Previous Release",
    changes: [
      "Added a 9-dot App Switcher and Launcher Screen to seamlessly switch between Children's Ministry Attendance, Watchman, and Save N Know inside one workspace.",
    ],
  },
  {
    version: "1.8.0",
    date: "2026-11-16",
    title: "PWA & Alerts, Smart Paste Attendance, Due Soon Transitions, First Timer Details & Prayer Sync",
    badge: "Previous Release",
    changes: [
      "Added Android/iPhone PWA support with configurable accountability alerts, smart paste attendance matching, a Due Soon church transition report tab (< 3 months), First Timer contact/gender/location capture with automatic FNF promotion on second attendance, excused-break yearly attendance counts from each child's first record, and reliable prayer saving with continuous member allocation.",
    ],
  },
  {
    version: "1.7.24",
    date: "2026-11-06",
    title: "Child Attendance Count From Registration Date",
    badge: "Previous Release",
    changes: [
      "Updated each child's attendance total count in People to start from when their data was added this year and continue yearly.",
    ],
  },
  {
    version: "1.7.23",
    date: "2026-10-14",
    title: "Prayer Duration Accounting, Age Demographics Redesign & Intelligent Shepherd UX",
    badge: "Previous Release",
    changes: [
      "Prayer Schedule Duration Accounting & DB Migration: Clicking a prayer schedule item opens the duration selector; user-selected minutes are recorded, persisted to Firestore, and totaled across all metrics. Migrated and normalized legacy completed slots with 0 duration to standard 30 minutes",
      "Clean FNF Terminology: Removed 'recurring' prefix from FNF across the app (Dashboard, Settings, Analytics), standardizing on 'FNFs' and 'FNF'",
      "Executive Age Demographics & Cohort Intelligence: Redesigned Demographics in Analytics Hub into a modern executive dashboard featuring Average Age, Cohort Volume, Dominant Group, DOB Data Quality alerts, D3 animated distribution, and strategic transition recommendations",
      "Context-Aware Shepherd Display: In Outreach Hub, shepherd name is omitted on member cards since the logged-in user is already viewing their assigned children. In People Hub, shepherd names display when viewing 'All Shepherds' and hide when filtered by a specific shepherd",
      "Year-to-Date Sunday Attendance Accounting & Clean Badge UI: Each child's Sunday attendance now displays their accurate attendance from the beginning of the year ({sundayAttended}/{totalSundays}) across church departments, with the excused break icon removed for a clean, distraction-free badge layout, and filtered Attendance History to exclude Wednesday services",
      "Refined People Hub Transfer Modal: Updated modal header to 'Transfer {Name} to a different church or branch', labeled Target Church with options strictly matching 'I', 'K', 'LJ', and 'UJ', and labeled Target Branch to exclusively list registered system branches without unassigned placeholders",
    ],
  },
  {
    version: "1.7.22",
    date: "2026-10-05",
    title: "Report & Dashboard Synchronization for Separate First Timers and FNFs",
    badge: "Previous Release",
    changes: [
      "Dashboard Status Breakdown & Targets: When switched to Separate First Timers and FNFs in Settings, Dashboard immediately displays distinct counts and badge cards for First Timers and recurring FNFs",
      "Church Membership & Population Metrics: Corrected church population filters across Multi-Church and Church Dashboards to include First Timers in active metrics when separated, with live reactive cache updates",
      "Comprehensive Report Formats (Mega Center, Consolidated, Single Church): Reports now generate independent 'FIRST TIMERS' and 'FNFS' rosters and totals when separated, ensuring coordination messages sent to WhatsApp accurately distinguish new visitors from returning guests",
      "Directorate & Annual Reporting: Directorate grand totals, zonal summaries, and Annual Attendance reports dynamically branch between combined 'FNFs' and separated 'First Timers / FNFs'",
      "Analytics Hub Intelligence & Prediction Targets: Stacked attendance charts, prediction models, and WhatsApp directory exports now track and predict First Timers and FNFs independently when separated",
    ],
  },
  {
    version: "1.7.21",
    date: "2026-10-05",
    title: "Cross-Component Synchronization, Rich Relationship Linking & Smart Empty States",
    badge: "Previous Release",
    changes: [
      "Smart Empty States with Active Filter Badges: Replaced blank or generic empty views in People Hub and Attendance Taker with intelligent, context-aware empty state panels featuring active search/shepherd/church/category pills and one-click reset buttons",
      "Interactive Shepherd Cohort Linking: Clicking on any active shepherd badge in People Hub or Attendance Taker immediately filters the view to that shepherd's cohort for rapid inspection",
      "Dangling Shepherd & Orphan Detection: If an assigned shepherd was archived, transferred, or unlinked, records now prominently display an amber 'Former / Inactive Shepherd' or 'Unlinked Shepherd (Reassign)' action badge rather than showing misleading unassigned text",
      "Household & Contact Relationship Badges: Members now show their linked household group and parent contact details with direct call links in tables and mobile cards",
      "Household Group Form Field: Added a dedicated Household / Family Group field in the member registration and edit forms to link siblings seamlessly",
      "Shepherd Allocations Empty Cohort Actions: When a shepherd has no children assigned yet, provides a direct 1-click button to assign children from the unassigned cohort",
      "Outreach Hub Relationship Linking: Outreach contact cards now display the child's assigned shepherd and provide reassuring empty state feedback when categories are up to date",
    ],
  },
  {
    version: "1.7.20",
    date: "2026-10-05",
    title: "People Hub Revamp, Shepherd Church Scoping & Label Cleanups",
    badge: "Previous Release",
    changes: [
      "Terminology Refinement: Standardized on 'First Timer' (and plural 'First Timers') without using 'Visitor', and standardized dropdown and filter labels on 'FNF' (and 'FNFs') rather than 'Friends & Family'",
      "People Hub Revamp - Comprehensive Fuzzy Search: Search now matches across member full names, assigned church, branch ID, phone and parent phone numbers, physical address, household names, assigned shepherd names, and calculated ages",
      "People Hub Revamp - Expanded Multi-Criteria Sorting: Added Name A-Z, Name Z-A, Attendance High-Low, Attendance Low-High, Recently Added (newest joins first), and Age (Youngest-Oldest and Oldest-Youngest)",
      "Strict Church Scoping for Shepherds: In both People Hub and Attendance Taker, shepherd filter dropdowns now strictly list only shepherds assigned to that specific church, rather than showing shepherds from other churches",
      "Modal Shepherd Scoping: In member edit and registration modals, assigned shepherd options now strictly filter to the selected child's church",
    ],
  },
  {
    version: "1.7.19",
    date: "2026-10-05",
    title: "Intelligent First Timers & FNFs Auto-Regrouping",
    badge: "Previous Release",
    changes: [
      "Intelligent Switch & Auto-Regrouping: When opting for separate First Timers and FNFs in Settings, children are automatically re-analyzed and reassigned based on empirical attendance count and historical records",
      "Attendance History Classification: Children with 1 or fewer attendance sessions are dynamically assigned as First Timers (Visitors), while recurring children with 2 or more sessions are assigned to Friends & Family (FNFs)",
      "Historical Fallback & Preservation: Added previousType to member records to ensure original classifications are preserved across merges and transitions without data loss",
      "On-Demand Re-Analyze Action: Added 'Re-Analyze & Regroup' action button and informative policy banner in Settings allowing leaders to re-classify children as attendance records accumulate",
    ],
  },
  {
    version: "1.7.18",
    date: "2026-10-05",
    title: "Component & Attendance Config, Sunday Pending Safeguard & Child Record Sunday Count",
    badge: "Previous Release",
    changes: [
      "Component & Attendance Configuration: Added dedicated settings section and tab to configure cross-app component behaviors, toggle combining First Timers & FNFs vs separating them with immediate app-wide reflection",
      "Annual Attendance Days Policy: Added configurable attendance count modes ('Sundays Only', 'Sundays & Wednesdays', and 'All Logged Sessions') with granular day-of-week inclusion toggles",
      "Child Record Sunday Attendance Count: Enabled explicit Sunday attendance count display (e.g. 'Sun: X / Y') on child badges and directory profile records",
      "New Child Attendance Safeguards: Fixed joined date initialization for new members, providing initial registration grace with clean 'New Member (0 sessions)' badge without false absence streaks or deactivation alerts",
      "Sunday Pending State on Dashboard: Ensured that on Sunday, if a church has not yet taken attendance today, their count displays as 0 with a 'Pending' badge rather than reusing the prior week's count, preventing false drops in accounting and insights",
    ],
  },
  {
    version: "1.7.17",
    date: "2026-09-30",
    title: "Unified FNFs (Friends & Family) & Database Migration",
    badge: "Previous Release",
    changes: [
      "Unified FNF Classification: Merged FNFs and First Timers (Visitors) into a single cohesive category titled 'FNFs' (Friends & Family) across the database and all application components",
      "Automatic Database Migration: Built seamless in-memory and Firestore persistence migration automatically updating legacy Visitor records to MemberType.FNF while preserving historical records",
      "Attendance Taker Unification: Streamlined quick-add modal, role chips, and filters to exclusively register and display FNFs, maintaining them unassigned from shepherds as per ministry guidelines",
      "Directory & People Hub Consolidation: Merged First Timers and Friends & Family table sections into a single 'Friends & Family (FNFs)' section, updating badges and member creation options",
      "Outreach Hub & Connect Directory: Consolidated Connect directory categories, filters, progress breakdowns, and member cards under unified 'FNFs' with 1-click full member promotion",
      "Reports, Analytics & Dashboard Synchronization: Unified WhatsApp reports, weekly attendance breakdowns, prediction targets, and dashboard status cards under FNFs",
    ],
  },
  {
    version: "1.7.16",
    date: "2026-09-30",
    title: "Shepherd-Scoped Add Member Modal & Generation Safeguards",
    badge: "Previous Release",
    changes: [
      "Shepherd-Scoped Add Member Modal: Restricted the 'Add Member' selection list in Outreach visitation sessions for logged-in shepherds exclusively to children assigned directly to their care",
      "Roster Integrity in Manual Selection: Filtered Add Member candidate children to active, inconsistent, and not active members only, strictly excluding FNFs, First Timers, and staff",
      "Enhanced Modal Context & UX: Added dedicated 'Your Assigned Children' header indicator, search placeholder, member status chips (Active/Inconsistent/Not Active), and informative empty state guidance when all assigned children are already scheduled",
    ],
  },
  {
    version: "1.7.15",
    date: "2026-09-30",
    title: "Shepherd-Scoped Visit & Prayer Generation Lock",
    badge: "Previous Release",
    changes: [
      "Strict Shepherd-Specific Generation: Locked visit and weekly prayer schedule generation for logged-in shepherds exclusively to children assigned directly to their care, preventing cross-shepherd or church-wide candidate leakage",
      "Unified Assignment Lookup: Implemented comprehensive multi-tier lookup (direct assignedTeacherId and division assignments) to reliably pinpoint children assigned to the logged-in shepherd across active sessions",
      "Safe Generation Fallbacks: Replaced church-wide fallback allocations with clear guided alerts prompting shepherds to request or complete child allocations before generating schedules when no children are currently assigned",
      "Member-Only Filtering: Guaranteed that generated outreach and prayer schedules only include active, inconsistent, and not active members, strictly excluding FNFs and First Timers",
    ],
  },
  {
    version: "1.7.14",
    date: "2026-09-30",
    title: "Visit & Prayer Generation Roster Refinement",
    badge: "Previous Release",
    changes: [
      "Targeted Visit & Prayer Rosters: Configured visitation and weekly prayer generation to strictly target active, inconsistent, and not active members only",
      "Excluded FNFs & First Timers from Generation: Removed Friends & Family (FNF) and Visitors/First Timers from automated and manual visit and prayer schedule algorithms, reserving pastoral follow-up slots for church members",
      "Shepherd Pool Hardening: Updated shepherd-assigned visitation and prayer generation filters to strictly draw from assigned regular members, preventing fallback assignment of unassigned FNFs or visitors",
      "Auto-Fill Candidate Filtering: Enhanced Outreach session auto-fill to exclusively propose active, inconsistent, and not active church members without staff, FNFs, or first timers",
    ],
  },
  {
    version: "1.7.13",
    date: "2026-09-30",
    title: "Dashboard Metric Streamlining & Shepherd Allocation Roster Refinement",
    badge: "Previous Release",
    changes: [
      "Streamlined Dashboard Overview: Removed Shepherd Coverage metric card and All Churches pastoral care breakdown rows to maintain a cleaner, focused high-level ministry pulse",
      "Optimized Dashboard Metric Grid: Adjusted StatCard layout to a balanced 5-column responsive grid (Total Membership, Retention Rate, Last Attendance, WoW Change, Membership Goal)",
      "Dedicated Member Allocations: Excluded Friends & Family (FNF) and First Timers (Visitors) from shepherd assignments within Shepherd Allocation so only active church members are divided among shepherds",
      "Automated FNF & First Timer Unassignment: Added automatic background unassignment and DB persistence for any existing FNF or First Timer records with assigned shepherds, keeping rosters strictly aligned with ministry guidelines",
      "Division & Balancing Safeguards: Hardened autoAllocateChildrenForChurch and calculateChurchDivisions routines to filter out FNF and visitor profiles when calculating target capacities and household clusters",
    ],
  },
  {
    version: "1.7.12",
    date: "2026-09-30",
    title: "Revamped Shepherd Cards, Prominent Unassign Actions, Hardened Persistence & Analytics First Timers Export",
    badge: "Previous Release",
    changes: [
      "Revamped Shepherd Card Headers: Modernized Shepherd headers with a deep purple gradient banner, distinctive purple Shepherd badge with shield icon, branch badge, capacity indicator (total / ~target), and styled action menu",
      "Always-Visible Unassign Hero Card in Transfer Modal: Added a prominent top-level 'Move to Unassigned Tray' action card and retained the footer unassign button, guaranteeing easy access at all times",
      "Explicit Quick-Unassign Buttons: Provided styled Unassign buttons with UserX icon across individual child cards in both Grid View and Side-by-Side View",
      "Hardened Unassignment Engine: Prevented auto-reassignment loops in calculation routines and ensured assignedTeacherId deletion across in-memory state, localStorage cache, and Firestore payloads for instant Unassigned Tray updates",
      "Enhanced Analytics Export: Expanded analytics export to include First Timers (Visitors) and Friends & Family (FNF), alongside grouped active, inactive, and inconsistent members with clean WhatsApp breakdowns",
      "Shepherd-Scoped Church Visibility: Restricted Shepherd Allocation Manager for shepherds and teachers to exclusively display their assigned church department (and branch), locking church switching and displaying a dedicated 'Your Church' indicator while preserving multi-church administration for leadership",
    ],
  },
  {
    version: "1.7.11",
    date: "2026-09-30",
    title: "Branch Shepherd Filters, Mobile Vacation Toggle, Collapsible Navigation & Pastoral Coverage Sync",
    badge: "Previous Release",
    changes: [
      "Branch-Scoped Shepherd Filters: Added dedicated branch-scoped shepherd filter dropdowns to both Attendance Taker and People Hub (MembersList) so coordinators and shepherds can view children assigned specifically to shepherds in that branch",
      "Accurate Shepherd Role Labels: Ensured shepherds in Attendance Taker display 'Shepherd' under their names when toggling to Shepherd attendance mode rather than 'Teacher'",
      "Outreach Hub & Dashboard Pastoral Divisions Sync: Live shepherd allocations now dynamically drive divisions and coverage metrics across all Outreach Hub tabs (Visit, Prayer, Connect, Track) and Dashboard calculations",
      "Concise Branch Identifiers: Standardized department and church display names across dropdowns, filters, headers, and cards to concise identifiers (I, K, LJ, and UJ)",
      "Collapsible Settings Navigation: Built an expandable/collapsible settings sidebar for desktop with icon toggle, paired with a compact accordion and horizontal quick-pill selector on mobile",
      "Mobile Vacation Toggle & Table Cleanup: Added the Vacation toggle button directly to mobile cards in People Hub and removed the Teens check column for shepherds on desktop tables",
      "Swift 0ms Response & Offline Queue: Strengthened optimistic updates with instant 0ms latency and automatic queued offline sync upon connection restoration",
      "Adaptive Child Name Wrapping & Enhanced Shepherd Holders: Enhanced Shepherd Allocation cards with full text-wrapping for multi-line child names, prominent purple role badges, and enhanced shepherd header containers",
      "Functional Unassign & Instant Reflection: Made 'Move to Unassigned' and direct quick-unassign buttons fully functional, immediately updating the unassigned roster, counts, and persistence across devices",
    ],
  },
  {
    version: "1.7.10",
    date: "2026-09-29",
    title: "Instant DB Auto-Save, Live Shepherd Badges & Multi-Component Sync",
    badge: "Previous Release",
    changes: [
      "Instant DB Auto-Save: All shepherd allocation movements, bulk transfers, auto-allocations, and custom family overrides immediately persist to Cloud Firestore and localStorage without requiring a manual save button click",
      "Live Cloud DB Status: Added real-time animated saving status ('Saving to Database...') and timestamped confirmation badges ('Auto-Saved & Live HH:MM:SS') with an on-demand 'Sync Now' action in Shepherd Allocation Manager",
      "Immediate Multi-Component Sync: Allocation modifications immediately propagate across the app, reflecting synchronously in Attendance Taker, People Hub (Members Directory), and Report Export",
      "Assigned Shepherd Badges in Attendance Taker: Displayed assigned shepherd badges on child attendance cards with direct visual indicators for assigned and unassigned children",
      "Shepherd Attendance Filter: Added a dedicated Shepherd Filter selector in Attendance Taker so shepherds and coordinators can filter rosters directly to their assigned children",
      "People Hub Shepherd Integration: Added assigned shepherd badges to both desktop table rows and mobile member cards, and added an 'Assigned Shepherd' selector inside the Member Edit Drawer",
      "Ghost-Free Allocation Sync: Hardened setHookedTeacherId and storageService to cleanly remove localStorage allocation keys when unassigning, eliminating ghost overrides across devices",
    ],
  },
  {
    version: "1.7.9",
    date: "2026-09-29",
    title: "Family & Household Decision Overrides in Shepherd Allocation",
    badge: "Previous Release",
    changes: [
      "Custom Family Decision Controls: Empowered users to explicitly decide whether children sharing surnames/phones are a family or independent individuals within Shepherd Allocation",
      "One-Click 'Not a Family' Separation: Separate coincidentally named children into independent records with 1-click, preventing unwanted household auto-grouping or transfers",
      "Cross-Surname Family Linking: Easily link siblings, cousins, or guardians with different surnames into a shared household unit with optional custom family names",
      "Interactive Family Decision Modal: Added intuitive family management modal accessible directly from child cards across Grid View, Side-by-Side Mode, and Unassigned Tray",
      "In-Transfer Separation Shortcut: Added direct 'Not in this family? Separate Child' action right inside the Transfer Modal for fast allocation workflow without leaving the dialog",
      "Multi-Campus Transfer: Support transferring members between different campus branches with automatic zone resolution in People Hub",
      "Full Persistence: Custom family choices (`householdId` & `householdName`) persist seamlessly to localStorage and Firestore and automatically influence auto-allocation and reports",
    ],
  },
  {
    version: "1.7.8",
    date: "2026-09-29",
    title: "Shepherd Allocations Manager, Instant Archiving & Shepherd Nomenclature",
    badge: "Previous Release",
    changes: [
      "Shepherd Nomenclature: Systematically replaced all user-facing references to 'Teachers' and 'Staff' with 'Shepherds' across Attendance Taker and People Hub",
      "Instant 0ms Archiving: Optimized single member archive and bulk archive actions to immediately dismiss confirmation dialogs and update local UI cache with zero delay while completing Firestore cloud sync in the background",
      "Interactive Shepherd Allocation Manager in Settings: Built a dedicated configuration view to visualize, organize, and reassign children to their shepherds per church department (UJ, LJ, K, I)",
      "Automatic & Manual Capacity Balancing: Added one-click 'Auto-Allocate & Equalize' ensuring balanced child quotas per shepherd while preserving household and sibling units",
      "Household-Aware Reorganization: Enabled moving individual children or entire family household units together between shepherds in a single click, with real-time capacity and quota indicators",
      "Unassigned Children Tray: Added a responsive unassigned tray with instant 1-click assignment and automatic even distribution among least-loaded shepherds",
    ],
  },
  {
    version: "1.7.7",
    date: "2026-09-28",
    title: "Attendance Day Intelligence, Household Shepherd Division, Persistent First Timers & Sunday Dashboard Pending State",
    changes: [
      "First Timers Persistence & Cross-Component Sync: Fixed multi-entry first timers saving in Attendance Taker by assigning valid church departments, flushing immediately to Firestore, and broadcasting cross-component dataUpdated events to eliminate data loss upon logout or refresh",
      "Attendance Day Intelligence: Replaced manual Sunday/LC Live switcher with backend day intelligence where Wednesdays are exclusively LC Live for shepherds (staff mode), Sundays support the 3 Sunday services (Joy, Enlargement, Special), and other days dynamically open for Special Services",
      "Dynamic Special Service Reusability: When saving attendance on non-Sunday/non-Wednesday dates, the app automatically reuses any existing event name already recorded for that date, asking for an event name only when none exists yet",
      "Static Header Controls & Floating Save: Positioned attendance header and save controls statically with names flowing underneath, accompanied by a floating quick-save button so users never need to scroll back up through long rosters",
      "Report Export Children Breakdown: Under 'TOTAL PRESENT', replaced individual service name listings with 'Children: X' alongside shepherds for clear, clean individual shepherd reports",
      "Sunday Dashboard Pending State: When it is Sunday and attendance has not yet been recorded, 'This Sunday' members and shepherds counts display 0 with a 'Pending' badge instead of falling back to the previous Sunday's numbers",
      "Equal Household Shepherd Division: Upgraded teacher division algorithm to cluster children with identical surnames (Mensah, Zong, Opoku, etc.), parent phones, and linked siblings (Sandra Omari & Kelvin Asante, Esther & Maeeva) under the same shepherd while strictly balancing total counts equally across all shepherds",
    ],
  },
  {
    version: "1.7.6",
    date: "2026-09-26",
    title: "Branch Coordinator Church Attendance Filtering, Global Children Terminology & Mobile UX Optimization",
    changes: [
      "Added church branch filtering for Branch Coordinators and Leadership in Attendance Taker: enabled department dropdown and quick-tap church pills (All, UJ, LJ, K, I) for effortless church scoping and name searching",
      "Unified nomenclature to 'Child' and 'Children': systematically replaced all user-facing instances of 'kid' and 'kids' across Dashboard, Outreach Intelligence, Analytics tables, and service summaries",
      "Optimized mobile screens and responsiveness in Attendance Taker: made the Members vs Shepherds mode toggle directly accessible on all screen sizes, removed mobile layout cramping, and prevented viewport clipping",
      "Enhanced mobile card layout in Members Directory: provided full width for child avatar, details, birthdate, and promotion bars, placing action buttons in a clean, dedicated bottom bar to eliminate squished cards",
      "Improved mobile navigation in Reports & Export: made tab titles fully legible and responsive with swipeable scroll, ensuring seamless access to WhatsApp and data management tools",
    ],
  },
  {
    version: "1.7.5",
    date: "2026-09-26",
    title: "Attendance First Timers Persistence, Seamless Save, LC Live & Inter-Church Member Transfers",
    changes: [
      "Fixed adding and saving First Timers during attendance: resolved state timing race by passing newly created first timers directly into confirmSave and awaiting storage write before onUpdate refresh",
      "Fixed target church assignment for First Timers so they automatically attach to the active church branch currently taking attendance instead of falling back incorrectly",
      "Enhanced attendance Save button: eliminated turning/spinning disk icon, creating a smooth, responsive, and seamless saving experience with instant visual confirmation",
      "Replaced Cell with LC Live across Attendance Taker: restricted LC Live exclusively to Wednesday, while allowing Joy, Enlargement, and Special services on all days of the week",
      "Fixed member and children transfers between church branches: removed unidirectional transfer restrictions to allow moving any member or child between any church branch (UJ, LJ, K, I, and Archive)",
      "Guaranteed atomic member updates on transfer and edit by strictly synchronizing churchId and assignedChurch and awaiting remote completion before refreshing list state",
    ],
  },
  {
    version: "1.7.4",
    date: "2026-09-25",
    title: "Shepherd Nomenclature Migration & Unified Prayer Accounting Synchronization",
    changes: [
      "Migrated user-facing nomenclature from 'Teachers' to 'Shepherds' across Dashboard, Attendance rosters, Member lists, Report Exports, Settings, and Outreach Hub",
      "Unified prayer time accounting across Dashboard, Prayer Wall banner, and TRACK tab, ensuring annual targets and intercession hours tally seamlessly",
      "Fixed YTD current-year filtering on OutreachHub prayer stats and aligned session duration accounting with actual scheduled slot minutes",
      "Refined Shepherd personal views in the TRACK tab to properly scope assigned children and intercessory prayer sessions to their roster",
      "Preserved full backwards compatibility with Firestore schemas and security rules by maintaining internal Role/MemberType constants while presenting Shepherd across all UI layers",
    ],
  },
  {
    version: "1.7.3",
    date: "2026-09-25",
    title: "OutreachHub Immediate Prayer Persistence & Achievement Metrics Accounting",
    changes: [
      "Fixed prayer completion persistence so marking and unmarking slots immediately write to Firestore (appData/main) and localStorage without relying on floating batch save buttons",
      "Resolved un-awaited debounced update race conditions in storageService: savePrayerSlot, savePrayerSlots, and saveOutreachSessions now strictly await remote Firestore completion",
      "Added atomic savePrayerSlots and saveOutreachSessions batch methods to prevent race conditions during bulk updates",
      "Fixed Branch Coordinator role classification in filteredLocalPrayerSlots preventing branch coordinators from having prayer slots hidden",
      "Added live Prayer Achievement & Accounting cards on Prayer Wall banner (Sessions Done, Time Interceded, Children Covered, Pending This Week)",
      "Added Prayer & Intercession Progress tracking card to the TRACK tab alongside Visits and Calls progress for comprehensive yearly outreach accounting",
      "Hardened defensive guards on (s.assignedMemberIds || []) across getMemberStats, PrayerSlotCard, and prayer schedule filters preventing undefined runtime exceptions",
    ],
  },
  {
    version: "1.7.2",
    date: "2026-09-24",
    title: "Instant Portrait Saving & Non-Blocking Cloud Synchronization",
    changes: [
      "Eliminated the unending save wait on portrait customization by decoupling UI modal closure from remote network upload tasks",
      "Optimistically applies the optimized 256x256 WebP portrait to member form state in 0ms, closing the Photo Studio modal immediately",
      "Protected cloud storage and fallback persistence with strict 2.5s timeout races, preventing SDK exponential backoff hangs on unprovisioned buckets",
      "Immediate persistence for existing member record updates and automatic background synchronization to Firestore",
    ],
  },
  {
    version: "1.7.1",
    date: "2026-09-24",
    title: "Dedicated Web Worker AI Processing & Zero-Freeze Studio UI",
    changes: [
      "Offloaded @imgly/background-removal neural processing into a dedicated Web Worker (src/workers/cutoutWorker.ts), guaranteeing 0% AI CPU load on the browser UI thread",
      "Eliminated all interface freezes, stutter, and main-thread blocking during subject isolation, maintaining steady 60 FPS across panning, zooming, and color picking",
      "Configured Vite worker code-splitting (worker: { format: 'es' }) for high-performance ES module worker compilation",
      "Sub-3ms interim algorithmic cutout with deferred frame yielding preventing any interaction delay during image selection",
    ],
  },
  {
    version: "1.7.0",
    date: "2026-09-24",
    title: "AI Neural Background Removal, Studio Depth & Zero-Lag Previews",
    changes: [
      "Dual-engine subject isolation combining dynamic in-browser AI neural background removal (@imgly/background-removal) with an instant ~15ms algorithmic fallback",
      "Subject visual depth enhancement: added 3D Studio Drop Shadow and Silhouette Edge Pop rim lighting to make the subject physically stand out from any chosen backdrop",
      "Zero-lag cached cutout architecture eliminating main-thread pixel re-computation during panning, zooming, rotation, and backdrop switching",
      "Instant live real-world previews for Card View (80px) and Roster Badge (40px) updated in real-time on the exact same frame",
      "New vibrant studio presets: Velvet Purple and Sunset Crimson added to the permanent studio collection",
      "Real-time background processing status indicators (AI Isolating, AI Studio Cutout, Smart Cutout Active) and quick Re-isolate button",
      "Enhanced Wednesday cell and mid-week attendance saving and report template preservation for Branch Coordinators",
    ],
  },
  {
    version: "1.6.0",
    date: "2026-09-23",
    title: "Consolidated Reports, Dual Camera & Subject Background Removal",
    changes: [
      "Permanent resolution of Branch Coordinator & Admin 'All / CM Church' report generation with multi-department consolidation across UJ, LJ, K, I, and N",
      "Corrected Branch Coordinator role evaluation preventing teacher profile classifications from suppressing the Mega Center reporting template",
      "Dual mobile phone camera integration with front/rear switching and native OS camera capture fallbacks",
      "Intelligent client-side portrait background removal (subject cutout) isolating child from room backgrounds",
      "Custom backdrop image upload and custom solid color picker with live preview and hex entry",
      "Removed generic sparkles across the entire application and introduced extensible AppLogoSlot brand architecture",
    ],
  },
  {
    version: "1.5.0",
    date: "2026-09-23",
    title: "Children's Photo Studio & Constant Studio Backgrounds",
    changes: [
      "In-browser Photo Studio with live webcam capture and drag-and-drop file upload",
      "Preset constant studio backgrounds (Church Indigo, Royal Blue, Warm Amber, Studio Slate, Fresh Emerald, Clean Light)",
      "Automatic circular framing, interactive pan/zoom (0.8x - 2.5x), and studio edge feathering",
      "Optimized 256x256 WebP compression (<25KB) with Firebase Cloud Storage upload and resilient Firestore collection fallback",
      "Reusable MemberAvatar with deterministic initials badges in the member directory, drawer, and attendance rosters",
    ],
  },
  {
    version: "1.4.0",
    date: "2026-09-23",
    title: "Thesaurus Auto-Attachment & Cascade Branch Renaming",
    changes: [
      "Automatic migration attaching all historical and new Thesaurus HQ data to Thesaurus across all tables",
      "Atomic branch rename cascade across members, attendance, finances, outreach, prayers, notifications, and sessions",
      "Context-aware activity notification engine filtered by role (Super Admin, Zonal Head, Coordinator, Teacher)",
      "Seamless multi-line text wrapping in Settings across zones and permission matrix without ellipsis dots",
    ],
  },
  {
    version: "1.3.0",
    date: "2026-09-20",
    title: "Granular Permission Matrix & Multi-tenant Organization",
    changes: [
      "Role-based feature and subfeature access control matrix across all leadership tiers",
      "Zonal and Branch structural hierarchy management with instant reassignments",
      "Multi-tenant data scoping for zones and branch coordinators",
    ],
  },
  {
    version: "1.2.0",
    date: "2026-09-15",
    title: "Attendance Taker with Punctuality & Dual-Service",
    changes: [
      "Punctuality tracking with 30-child capacity thresholds",
      "Joy Service and Service 2 dual-service attendance logging",
      "Bulk attendance check-in and search filtering",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-09-01",
    title: "Initial Children's Ministry Directorate Release",
    changes: [
      "Core member management, attendance logging, and basic dashboard metrics",
      "Cloud Firestore real-time synchronization with 0ms local storage caching",
    ],
  },
];
