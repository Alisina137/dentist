# DandanLink — project state

Product specification: DandanLink v1.0 (13 November 2026).
Engineering process: Software Development Workflow **v10** (supersedes earlier editions).
Repository: Alisina137/dentist. Local IDE folder: `D:\projects\dentist`.

## Current phase: PH14 verified patient identity, profile, consent and family authorization

Status: **PH01–PH13 implemented and tested. PH14 verified patient login, explicit onboarding, private profiles, preferences, minor guardian consent and independent adult authorization implemented on a feature branch; CI validation and acceptance required before merge. Human clinical consent/guardian law, credential policy, accessibility, localization and privacy sign-offs remain production gates**.
This is a foundational development release, not a medical records or production healthcare system.

### PH03 installed features
- Clinic-specific immutable owner membership created at clinic creation, with backfill for existing PH02 clinics.
- Invited members can hold one scoped role per clinic: owner (protected), manager, dentist, receptionist, assistant, cashier.
- Owner and manager invitation flows use verified-email invitations, 7-day token expiry, hashed tokens, resend and revoke.
- Managers cannot invite or grant manager/owner role, edit their own privilege, or manage owners.
- High-risk staff/role changes require verified 2FA; role change/suspension/revocation destroys account sessions to enforce immediate revocation.
- Multi-clinic role selection; each request verifies tenant membership server-side. A tenant switch forces a full page reload and private fetches use no-store.
- Team, Dentists, Invitations tabs; role-scoped staff detail; security/access audit and self session list.
- Dentist professional identity drafts with version checks and explicit unverified status. No public verified profiles.
- Plan's staff capacity is enforced on invitations. Owner and pending valid invites count against limit. Subscription expiry blocks new invitations.
- CI test suite covers mail verification/acceptance, role ceilings, dentist drafts, plan scope, audit and session revocation.

### Routes
Clinic UI: /clinic, /clinic/staff?tab=team|dentists|invitations, /clinic/staff/:membershipId,
 /clinic/settings/security, /clinic/invite?token=..., /clinic/2fa.
API: /v1/team/context, /v1/team/sessions, /v1/team/invitations/{preview,accept},
 /v1/team/clinics/:clinicId/{team,dentists,invitations,security,staff/:membershipId}.
PH02 clinic owner onboarding, subscription settings and platform verification remain operational.

### Not included yet
Recorded appointments/queue, clinical encounters, dental charting,
financial ledgers, dentist credential verification or public booking. Future planned navigation is hidden until implemented.

### Verification limits and follow-up
GitHub Actions is configured to run PH01–PH03 integration against a real temporary PostgreSQL server, plus TypeScript and production web builds. Actual local browser/device review, SMTP delivery, human translation review, credential validation, retention, backup restore and healthcare security/legal acceptance remain outstanding.

See docs/PH03-ACCEPTANCE.md for the full acceptance matrix and manual checks.
Next phase after PH06: **PH07 — Clinician worklist, encounters and private files**.

## Platform/dev-command adjustment — 13 November 2026

This is a development-platform adjustment, **not PH04**. All PH01–PH03 features remain in scope.

**Patient UI**: new native `apps/mobile` application (Expo SDK 57 / React Native) for
Android Expo Go. The default patient navigation is Home, Appointments, Saved and Account,
with Dari/Pashto RTL and English LTR, stored non-sensitive local preferences,
honest empty/unreleased states, and optional API connectivity check.
Patient registration, published dentist listings, actual availability and booking
will be delivered during their respective planned patient phases.

**Web UI**: `pnpm dev:admin` serves the platform admin dashboard at
`http://localhost:3000`, and `pnpm dev:clinic` serves the clinic management
dashboard at `http://localhost:3001`. `pnpm dev:mobile` starts Expo Go with
`--tunnel --clear --go`. `pnpm dev` runs the API and both web panels.
`pnpm dev:patient:web` remains an optional informational/SEO page on port 3002;
it is not part of the default `pnpm dev`.

**Authentication origins**: the root `.env.example` and CI defaults reflect
the swapped web ports. Existing local `.env` files need
`pnpm dev:ports:sync`, which preserves DB/auth credentials and updates only
admin/clinic origin values. Physical phone network traffic needs a reachable
`EXPO_PUBLIC_API_URL` in `apps/mobile/.env` for backend features; an Expo
Metro tunnel does not tunnel Express port 4000.

**Validation**: Node platform command tests, pnpm typecheck, web production
builds and Expo Android bundling are CI gates. Manual Expo Go device testing,
app store SDK compatibility, mobile connectivity, and visual RTL QA remain
external verification steps. No real clinical data or booked appointments yet.

## Development-only email policy

- To simplify local testing, `.env` may opt into `DEV_SKIP_EMAIL_VERIFICATION=true` when `NODE_ENV=development`.
- Signup sends no verification mail in that mode, and login/clinic/team/admin APIs allow an unverified email **only locally with the explicit flag**.
- Database emailVerified stays false until verified; production and CI test contexts still require verification.
- `pnpm dev:auth:no-email` adjusts only the flag in an existing development `.env` file.
- Platform admin still requires an existing account, an explicit owner-specified admin bootstrap and TOTP MFA before entering protected admin routes.
- No real patient data or public production launch is authorized while development email verification is disabled.

## PH05 — Patient registry delivered independently of PH04
Status: PH05 merged to main (538e06c); web browser and production privacy checks remain separately required.
Product specification explicitly permits PH05 after PH03 in parallel with PH04.
Clinic UI: /clinic/patients (search/status/sort/10-or-20 pagination),
/clinic/patients/new, /clinic/patients/import, /clinic/patients/:patientId
and /clinic/patients/:patientId/edit.
Backend: clinic-local patient numbers, authenticated role-scoped demographic registry,
medical intake stored separately and readable only by qualified clinician roles,
duplicate candidate confirmation, and resumable idempotent CSV import.
Imported records are never falsely marked as having individually accepted
the privacy notice. Import does not include histories, X-rays, visits or billing.
PH04 now implements services/chairs/hours as a separate additive phase; PH06 scheduling is not yet live. Production handling of real clinical information requires PH19 approval.
See docs/PH05-ACCEPTANCE.md for detailed role matrix and remaining verification.

## PH04 — Real clinic operations and availability previews

- Clinic web modules: `/clinic/services`, `/clinic/resources`, `/clinic/settings/hours`.
- Service catalog: durations, buffer, AFN estimate, chair requirement,
  active/inactive state and immutable version/price history.
- Clinic resources: chairs/rooms, unique internal code, equipment, status;
  cannot deactivate a resource still assigned an active chair schedule.
- Hours & Holidays five live tabs: clinic weekly schedule, dentist shifts,
  chair-specific hours, exceptional closures, and safe candidate preview.
- Saturday-first Afghanistan schedule, validated nonoverlapping breaks,
  version-checking for concurrent updates, explicit clinic closures.
- Candidate availability is clinic-hours ∩ dentist shift ∩ optional chair
  shift minus breaks/closures, with duration+preparation buffer. UTC
  timestamps use the Asia/Kabul IANA timezone. No bookings/holds yet.
- Owner PH02 onboarding and dashboard now link to an actual operations
  checklist; staff workspace navigation has grouped icon+label links.
- No public listings, verified professionals or public patient booking have been
  published. No fake appointments or default stored availability.
- New migration `0004_services_resources_hours.sql` is additive even
  when PH05 migration `0005_patient_registry.sql` was applied first.
- Automated AC04 tests cover clinician permissions, resource conflicts,
  versions, staff plan limits, Saturday candidate windows, holiday overrides,
  Kabul time conversion and correct inactive/empty states.
- Pending manual: real browser UX and focus QA, RTL native language review,
  privacy/security/retention/backup approval before real medical data.
- Next planned phase is PH06 appointments and queue.

See docs/PH04-ACCEPTANCE.md and docs/PH05-ACCEPTANCE.md.

## PH06 — Clinic appointments, safe bookings and arrival queue

- Clinic calendar `/clinic/appointments` has synchronized Day/Week/Month, Saturday-first.
- New wizard `/clinic/appointments/new` selects active patient, service, dentist, chair, source and time.
- Details `/clinic/appointments/:id` shows original estimate snapshot, true status and audit timeline,
  with atomic rescheduling and role-gated check-in, cancellation and no-show.
- Queue `/clinic/appointments/queue` has real Expected/Arrived/In Treatment/Complete states.
- Patient records link to real appointment history; owner's dashboard has live activity cards.
- Migration `0006_appointments_queue.sql` adds PostgreSQL GiST exclusion for overlapping clinician
  and chair times, idempotent actions and immutable events. Status actions are audited.
- PH04 schedule, holiday, service, chair changes and PH05 patient archival block invalidating
  future confirmed visits; no silent deletion or retroactive repricing.
- Clinic data never appears in public patient/Expo interface; assistants see redacted calendars,
  dentists see own cases. Public booking, clinical encounter/chart, invoices remain future phases.
- Full responsive Dari/Pashto/English localized navigation, real calendar/queue tabs, touch mobile
  agenda, empty/loading/error controls. Browser UX/keyboard/a11y and legal review remain pending.
- CI tests: `tests/phase06-validation.test.mjs`, `tests/phase06-integration.mjs`.
- Next: PH07 clinical worklist and private encounters. See docs/PH06-ACCEPTANCE.md.


## PH07 — Clinical worklist, notes and private files

- Clinic clinical sidebar entry appears for dentist, assistant, and clinician-enabled owner/manager roles.
- Clinicians get Today / Pending Notes / My Cases; assigned encounters link to Visits and private Files.
- Visits can originate from checked-in appointments or clinician-authorized unscheduled care; assistants only open appointment-associated drafts.
- Structured complaint, findings, assessment, history provenance, performed procedures and follow-up are versioned.
- Signed baseline is immutable at PostgreSQL trigger layer; reasoned clinician amendments append rather than replace signed content; stale revisions rejected.
- Tenant-scoped JPG/PNG/PDF bytes are stored in a guarded DB table, not in public storage; clinical-only upload/download with MIME/magic and size guards.
- Tablet/phone responsive UI, keyboard focus, role-specific navigation, Dari/Pashto/English localization, retry messaging and in-memory form preservation.
- Integration/quality evidence in `tests/phase07-validation.test.mjs` and `tests/phase07-integration.mjs` plus GitHub Actions.
- **Not production approved:** no malware scanner, no verified at-rest encryption/retention signoff, no real patient-data go-live until medical/legal/security review and PH19 gates. See `docs/PH07-ACCEPTANCE.md`.
- Next planned phase: PH08 permanent/primary FDI odontogram. 


## PH08 — Interactive FDI dental chart (C12 / AC08)

- Route `/clinic/patients/:patientId/chart` is now a patient-contextual screen linked from Overview and Visits, with authorized clinician/assistant role safeguards.
- Complete permanent FDI map (11–48) and primary map (51–85), anatomically oriented independent of RTL, SVG illustrations, selectable teeth and keyboard arrow control. Mobile horizontal scroll/zoom and numbered selector.
- Distinct Current / Selected Visit / Historical chart modes. Current/latest and as-of date use latest **validated** dated finding per tooth; earlier findings remain in patient history.
- Tooth inspector shows condition, optional surfaces/notes and authoritative date/clinician/encounter provenance. All records append-only; correction is a new dated observation rather than mutating old evidence.
- Authorized clinician writes validated findings linked to their encounter; an assistant may submit only an authorized own encounter's draft, which must be validated by assigned clinician before current-status release.
- Tenant/case scoping enforced server-side. Receptionist/cashier/platform admin and cross-tenant access denied. Signed chart content never appears on public or patient API.
- New migration `0008_fdi_dental_chart.sql` with FDI/condition/dentition constraints, scoped encounter FK, idempotent write keys, immutable history trigger and indexed validated projection.
- Tests: `tests/phase08-validation.test.mjs`, `tests/phase08-integration.mjs`, `tests/phase08-immutability.ts`; CI includes HTTP/PostgreSQL and prior phase regressions.
- **Not production ready:** clinically reviewed anatomy, accessibility/RTL inspection, legal/medical retention, security/data backup checks still required; chart shapes are schematic, no diagnosis/billing.
- Next phase: PH09 treatment plans and consent. See `docs/PH08-ACCEPTANCE.md`.


## PH09 — Treatment plans, consent, progress and estimates (C13/C14 / AC09)

- Plan status groups Draft / Proposed / Accepted-In Progress / Completed / Discontinued, searchable list and create action at `/clinic/patients/:patientId/treatments`.
- Dedicated plan detail with Summary, Stages, Estimate, Consent and Timeline tabs. Patient Overview, Visits and Dental Chart include Treatments navigation.
- Authorized clinician creates/revises multi-stage care proposals, with service catalog price/version snapshots and 100% clinic/private patient scope. Estimated AFN amounts are not invoices, charges or paid revenue.
- Stages require explicit start; completion requires signed PH07 encounter with matched performed procedure and tooth references. No inferred treatment from appointment or service booking.
- Explicit recorded in-person patient/guardian attestation with named witness, scope and time. Changing an accepted proposal creates a new version requiring new consent; withdrawal suspends stage work; reasons are required for discontinuations and skipped stages.
- New migration `0009_treatment_plans.sql` and PostgreSQL constraints preserve immutable proposal versions, consent history, events, and completed-stage evidence.
- Clinician-private detail endpoints, low-privilege status-only summary and finance projection, optimistic update revisions, actor audit, and subscription gates.
- Tests: `tests/phase09-validation.test.mjs`, `tests/phase09-integration.mjs`, `tests/phase09-immutability.ts`.
- Medical, legal consent, device accessibility, backup/retention and privacy sign-off remain required before real patient data; PH10 handles invoices and payment ledgers.
- Next phase: PH10 patient billing and receipt ledger. See `docs/PH09-ACCEPTANCE.md`.


## PH10 — Clinic patient invoices, ledger and finance screens (C16, C18–C22, AC10)

- The clinic sidebar has a real **Finance** workspace for owner/manager/cashier/receptionist. Receptionist gets invoice handling but not clinic-wide overview/payments/balances. Dentists/assistants/platform admin have no clinical finance access.
- Finance Overview shows true receipt and receivables KPIs; Invoices provides Draft/Issued/Partially Paid/Paid/Overdue/Void and full create/edit/issue/void flow; Payments offers an auditable ledger and CSV; Balances supports current/1–30/31–60/61+ aging.
- Patient records get Billing with Invoices/Payments/Statement, true 3-way totals, invoice receipt print; cashier has no chart/clinical details link.
- Billing requires a completed appointment, signed performed procedure, or completed treatment stage. Drafts snapshot the clinic service price or accepted treatment proposal price. Invoice source cannot be double-charged while nonvoid; issue never marks paid.
- Cash/manual transfers allow idempotent partial payments with locked invoice totals. Owner can make reasoned compensating reversals and noncash credits; original ledger records remain immutable. AFN integers only; no online gateway or automatic refund.
- Private print-friendly receipts, guarded API, correct clinic scope and low-privilege role restrictions, English/Dari/Pashto localization and responsive layout.
- Migration: `0010_patient_billing_ledger.sql`. Tests: `tests/phase10-validation.test.mjs`, `tests/phase10-integration.mjs`, `tests/phase10-immutability.ts`.
- Production gates: cashier and owner approval of finance reconciliation, bank transfer verification, tax requirements, legal invoices, external refund policy, privacy and accessibility sign-off.
- Next PH11: expenses, unrelated to patient invoice balance. See `docs/PH10-ACCEPTANCE.md`.


## PH11 — Operational expenses with auditable correction history (C18/C23, AC11)

- Finance navigation now includes **Expenses** for owner, manager, cashier, integrated into the same responsive and localized workspace. Reception/clinical roles cannot see expense data.
- Create an operational expense with required date, category, description, positive AFN amount, payment method and optional reference, attribution, verified private PDF/PNG/JPEG receipt.
- Filter/search/paginate expenses and open detailed history. Correct with reason and immutable version snapshot; owner/manager can terminally void with reason; posted expense and receipt evidence cannot be deleted or silently overwritten.
- Finance Overview compares real manual net PH10 cash collections with posted PH11 expenses by Kabul-local date range; category totals for owner/manager. This is a **cash-flow comparison, not certified accounting profit or tax revenue**. Noncash credits are excluded from cash collections; invoices remain entirely unchanged.
- Tenant- and role-scoped API, unique action idempotency, transaction locks, auditable actor/timestamps, no patient-linked expense data; private no-store receipt download with MIME/header and digest verification.
- Migration: `0011_clinic_expenses.sql`. CI integration: `tests/phase11-integration.mjs`; static: `tests/phase11-validation.test.mjs`; PostgreSQL immutable evidence: `tests/phase11-immutability.ts`.
- Requires human owner/accountant approval, bank verification policy, legal receipt/retention handling, security and RTL/accessibility acceptance before using real data.
- Next phase: PH12 moderated public clinic listings and professional verification. See `docs/PH11-ACCEPTANCE.md`.


## PH12 — Clinic listing, verified dentists and public-approved-only profiles (C28, A04–A05, A08)

- Owner/manager **Clinic Listing** workspace includes Overview, Dentists, Photos, Booking Rules and patient-facing Preview; explicit readiness checklist validates verified affiliation, public services, media rights, location, real clinic/provider schedule and available slot; drafts are versioned and pending revisions locked for independent review.
- Dentist credential submission accepts attested private PDF/PNG/JPEG evidence; MFA-gated platform admin verifies real clinic membership and unchanged dentist profile version, records manual review basis and permanent reason. No invented external registry verification.
- Admin sidebar has Dentists (Pending/Verified/Rejected/Needs changes/Revoked with evidence review) and Marketplace Listings (Pending/Published/Hidden, side-by-side versions, approve/reject, emergency hide/reinstate and audit).
- Approved clinic direct-link patient preview is public only after independent moderation. Public service price/version and dentist credential snapshot are approved/pinned; later loss of verification or clinic suspension removes public eligibility. No search until PH13 and no patient booking CTA until PH15.
- PostgreSQL migration `0012_public_listings_credentials.sql`; UI `phase12.tsx`, API `listing-router.ts`, `tests/phase12-validation.test.mjs`, `tests/phase12-integration.mjs` and `tests/phase12-immutability.ts`.
- Owner clinic approval, credential license checks, privacy/photo rights, safety, manual accessibility and media retention controls remain go-live gates.
- See `docs/PH12-ACCEPTANCE.md`. Next PH13: fast patient public discovery and verified clinic search.

## PH13 — Fast patient public discovery and honest clinic/dentist profiles

- A real **patient Home** at `/` replaces the no-listings placeholder. Public **Find Care** `/search` and **About** `/about` are linked from the site header. Clinic profiles `/clinics/:clinicId` and dentist profiles `/clinics/:clinicId/dentists/:dentistId` are fully functional; all with English/Dari/Pashto translations, RTL/LTR and local calendar display.
- The search index contains approved/public clinic, dentist and real service text *only*. `0013_public_discovery_index.sql` adds trigram and city/fee/specialty/service indexes, refresh triggers on approved public revisions and clinic name/city, and a live verification/suspension/active-service/valid-subscription security gate. Clinic credential revocation immediately removes search visibility; no patient records indexed.
- `GET /v1/discovery/{facets,search,clinics/:id,clinics/:id/availability,clinics/:id/dentists/:dentistId}` supports true city/name/service/specialty/fee/date filters, URL-persisted pagination, verified-only dentist cards, opt-in geolocation distance sort, real opening hours and live unbookable appointment candidates. Real slots come from existing PH04/06 schedule and bookings, never seeded or guessed.
- User-facing CTAs lead to legitimate public clinic profile, contact phone or directions (external map link). No self-service booking until PH15, patient account until PH14, or reviews until PH17.
- Tests: `tests/phase13-validation.test.mjs` and `tests/phase13-integration.mjs`; CI migration, complete prior-phase regressions, strict TypeScript, web builds and Expo Android bundle.
- See `docs/PH13-ACCEPTANCE.md`. Next **PH14**: patient identity, profile preferences, consent and dependent permissions.

## PH14 — Patient identity and consent-based family directory

- Patient site adds complete sign-in, email verification, signup, recovery and optional existing-account MFA challenge; `/account/onboarding` captures verified adult/legal consent, terms and privacy version, name and selected city.
- Protected `/account` dashboard has actual profile, family, notification/calendar/language, privacy (consent ledger, account-only export), and security (session list/revocation, recovery) pages, with localised English/Dari/Pashto and responsive mobile/RTL layout.
- `/v1/patients` is an authenticated, explicit-consent and tenant-independent patient portal. Data migration `0014_patient_identity_family.sql` creates isolated patient portal profiles, default-off notification preferences, guardian-attested child identities under 18, independent adult acceptance invitations, active/revoked family delegates and immutable consent log. Medical/billing records remain clinic private and are never linked by matching names/emails/phone.
- Adult grants only take effect when the verified adult consents through their own account. Invite response avoids email account enumeration and inviter cannot reveal existing email matches. Both guardian and adult may revoke the grant. A minor turning 18 loses effective guardian authority pending independent consent.
- Future patient booking or clinical record access remains PH15; family consent in PH14 does not automatically grant access to PH05/PH07 clinic records. Account data export excludes all clinic PHI.
- CI adds `tests/phase14-validation.test.mjs` and `tests/phase14-integration.mjs`; see `docs/PH14-ACCEPTANCE.md`.

## Patient mobile/web experience refresh (23 reference screenshots, Nov 2026)

- Expo mobile now has genuinely working PH13 public discovery in native UI: approved current clinic cards, treatments, city/specialty/service search and sorting, dentist profiles, published-only gallery, opening hours and PH06 live preview candidate slots. Homepage and result states use real API data rather than fake doctors or static 'coming soon' cards.
- Native bottom navigation has **Home / Explore / Saved / Account**; saved uses non-sensitive public clinic IDs in AsyncStorage with live eligibility rechecks; logged-in PH14 identity/family management opens secured patient website only if configured. Locale/calendar are in Account, not header. Fully localized Dari/Pashto/English, responsive RTL/native safe-area.
- Patient web additionally has mobile bottom navigation to actual Home/Find Care/Family/Account routes, collapsible mobile search filters, gallery of reviewed clinic photos, scrollable 7-day schedule previews, updated blue styling, and confirm password for sign-up.
- Booking, patient appointment history, bills, reviews, ratings, rewards, campaigns, medical record linking, unverified credentials and native password auth **not invented**. See docs/PATIENT-EXPERIENCE-REFRESH.md for per-screen 23-reference mapping and future PH15/16/17 scope.
- No migrations or API behavior change required. Strict mobile/web TypeScript and Android Expo export tested in CI; public PH13 and secure PH14 regression checks retained.


## PH15 — patient web booking and verified record release (14 November 2026)

**Implementation:** Patient website now has an actual five-step booking wizard from
approved dentist/clinic pages, self or authorized family subject, live Afghanistan-time
slots, published fee/notice policy and confirmation receipt. `/appointments` supports
upcoming/past/cancelled lists and private detail, cancellation and rescheduling. Clinic
appointments include dedicated online requests (manual accept/reject; auto confirmation
where configured), served from the existing PH06 exclusion-protected calendar.

PostgreSQL migration `0015_patient_booking_links_notifications.sql` introduces
booking ownership and idempotency, record-link proof workflow with in-person staff
verification, individually permitted signed-care-summary/issued-receipt releases,
and consent-aware booking notification queue. Clinic approved-record release controls,
request queue, notifications delivery state, new patient account navigation, and
localized RTL English/Dari/Pashto components are implemented.

**Privacy/production:** Portal account association and patient supplied number do not
grant old clinic records. Records appear only after explicit clinic match and individual
release; owner can revoke. No native private patient booking/auth until PH16. SMS/push
remain disabled; SMTP is opt-in, generic and durable. Human healthcare/legal review,
testing on physical devices, privacy retention and threat-model gates remain PH19.
See `docs/PH15-ACCEPTANCE.md` and CI checks including PH15 integration.


## PH16 — Native patient application parity

- Expo Go patient app now has Home, Explore, Appointments, Saved and Account with actual native booking and signed-in account workflows; profile and booking navigation remain RTL-aware for Dari/Pashto and LTR for English.
- Better Auth adds signed bearer session support for native clients. Tokens are kept in Expo SecureStore, never in AsyncStorage; session restoration, explicit sign-out, verified patient onboarding, family, profile and notification preferences are native.
- Patient booking is wired to PH15's existing verified clinic/dentist/service availability and transactional booking/cancellation/reschedule API. Manual approval remains a pending request, never a fabricated confirmed appointment. A booking or approval will appear in the PH06 clinic calendar.
- `0016_native_favorites.sql` and `/v1/patient-favorites` persist account-scoped clinic/dentist favorites; list and writes recheck current public eligibility. Guest local clinic shortcuts can be migrated after login.
- Native push/SMS are **not** advertised or enabled without provider and opt-in. Existing signed/shared records remain individually clinic-controlled; the optional patient web records link does not expose any unapproved data.
- CI adds `tests/phase16-validation.test.mjs` and `tests/phase16-integration.mjs`; see `docs/PH16-ACCEPTANCE.md`.
- Production clinical data, regulatory, retention and full physical-device Android/iOS acceptance still require PH19 human review.


## PH18 — Role-safe reporting, nonclinical support, platform operations

- Clinic reports at `/clinic/reports` with Appointments / Patients / Revenue, Kabul-local dates and aggregate-only CSV; PH10 manual net payment ledger (credit excluded) reconciled by method, issued invoices and posted expenses shown as different measures.
- English/Dari/Pashto public Help, private verified-user support tickets, messages and resolutions. Platform Support, Analytics, Security and Settings screens, bounded taxonomy/template configuration, MFA-only delegated nonclinical support agents.
- `0018_reporting_support_operations.sql`, `insights-router.ts`, `support-router.ts`, `ops-access.ts`, `phase18.tsx`, `phase18-admin.tsx`, `phase18.css`. Support history immutable; suppressed 1–4 aggregate platform counts; support prohibited from clinic/medical endpoints.
- Validation/integration: `tests/phase18-validation.test.mjs`, `tests/phase18-integration.mjs` and CI PH18 integration. Requires applying `pnpm db:migrate` before services start. See `docs/PH18-ACCEPTANCE.md`.
- **Not approved for live patient data:** PH19 production readiness, privacy and legal gate remains. No certified financial statements, PHI export, cross-branch accounting or diagnosis is implemented.


## Clinic Phase 29 — CI synthetic multi-account E2E, cross-role access, native MFA device evidence (19 November 2026)

- Phase28 merged (`b332526`); the code-level Admin, Clinic deep-link and Patient MFA gaps are addressed, but human/device sign-offs are outstanding.
- Phase29 adds `tests/clinic-phase-29-synthetic-journey.mjs` to GitHub PostgreSQL CI: real test-only clinic team, internal booking→queue/check-in, clinician draft restriction, patient consent isolation, cross-tenant and admin denial, staff suspension/session invalidation and audit, symbolic telemetry without private data.
- `tests/clinic-phase-29-synthetic-readiness.test.mjs` validates that **Android and iOS, clinic and patient** MFA evidence cannot be declared complete without all 32 witnessed, ticketed cases.
- `scripts/phase29-device-mfa-check.mjs --init` / `--verify` creates and verifies a local-only evidence manifest at ignored `.patient-acceptance/phase29-device-mfa.json`. All start **NOT_RUN**: this is not proof of device execution.
- There is **no migration, dependency, app-secret or production-policy change** in Phase29. Independent PH19 clinical/privacy/security/accessibility/legal pilot clearance remains **NO-GO**, regardless of CI or device manifest state.
- Acceptance and device matrix: `docs/CLINIC-PHASE-29-SYNTHETIC-E2E-MFA-ACCEPTANCE.md`.


## Clinic Phase 30 — Redacted operations monitoring and backup watchdog (19 November 2026)

- Phase29 synthetic multi-account CI tests merged on main (`91c4953`). Android/iOS physical device MFA evidence and independent PH19 signoffs still pending.
- Phase30 adds bounded, low-cardinality 401/403/409/5xx/DB readiness response alert thresholds with 5-minute buckets and 15-minute suppression, including Better Auth and all private API routers. No route/ID/query/body/token/PHI enters alerts; only fixed event categories and counts.
- SMTP staff invitation failure, patient notification delivery exhaustion/unconfigured transport/worker error, and aggregate stale queue are redacted signals; existing consent, retries and transaction semantics are unchanged.
- An hourly operator-source backup/restore metadata watchdog checks strict timestamp schema and age (backup 26h, restore 30d) when configured; absence in production emits `backup_heartbeat_unconfigured`. The external metadata is **not** independently verified backup evidence.
- `pnpm qa:operations` offers a non-mutating operator check. Tests: `tests/clinic-phase-30-operational-observability.test.mjs`. No database migration, package dependency or PH19 release switch change.
- Production alert delivery, backup reliability, mobile device security, clinical/privacy/accessibility legal approvals remain **NO-GO**, including `PH19_ALERTS_APPROVED` until independent review.
- Acceptance: `docs/CLINIC-PHASE-30-OPERATIONS-OBSERVABILITY-ACCEPTANCE.md`.


## Clinic Phase 31 — HMAC alert delivery, retry journal, and synthetic failure drills (19 November 2026)

- Phase30 protected, low-cardinality operational alert sink now supports an optional Phase31 forwarder without changing any clinical, booking, consent, role or MFA decision.
- `apps/api/src/phase31-alert-delivery.ts` verifies exactly seven whitelisted alert fields and a strict public HTTPS hostname, signs a redacted request with HMAC SHA-256, uses a stable per-event UUID, and refuses redirects. 2xx only is treated as transport acknowledgement; 429/5xx/network errors retry, other 4xx/redirects are final denials.
- A process-specific, private local on-host spool journals events before sending using fsync and atomic rename (128 bounded events, max six attempts/24h, exponential delay); pending IDs survive process restart. This is an optional adapter, not replicated/HA production alert infrastructure. Unsafe journal paths, permissions or corruption disable forwarding and preserve the existing console redacted alert sink.
- `apps/api/src/phase31-alert-runtime.ts` processes up to four due events per five-second interval, warns on 5-minute alert lag, exhausted/rejected events, saturated queue and failed journal persistence without leaking secrets.
- `pnpm qa:alerts` validates operator configuration; `pnpm qa:alerts:synthetic` explicitly POSTs one labeled non-incident probe to an independently configured collector. No external collector was configured or contacted during engineering work.
- `tests/clinic-phase-31-alert-recovery.test.mjs` simulates transient/permanent webhook failures, restart, spool corruption, HMAC validation, unsafe destinations and redacted booking/DB outage alerts. Existing Phase29 real PostgreSQL CI and Phase30 telemetry remain active.
- No new packages or migrations, no PH19 approval flag modifications. `PH19_ALERTS_APPROVED` and healthcare production pilot remain **NO-GO** until operator verifies an actual hosted collector and independent security, legal/privacy, clinical, accessibility and backup signoffs.
- Acceptance: `docs/CLINIC-PHASE-31-ALERT-DELIVERY-RESILIENCE-ACCEPTANCE.md`.


## Clinic Phase 32 — Native privacy on resume, multilingual accessibility, device UAT tracker (19 November 2026)

- Native Patient and Clinic session lifecycles now hide private views on suspension and require fresh verified Better Auth and patient/clinic role context when app becomes active; old in-flight requests cannot repopulate stale patient/clinic views. No cached PHI is treated as valid while offline.
- Workspace switch removes the local SecureStore session **before** navigating, refuses the change when secure deletion fails, and attempts remote session revocation best effort. Async workspace storage writes are serialized to prevent stale saved choices.
- Patient/Clinic UI improvements: more accessible onboarding radio states/labels, full English/Dari/Pashto translations on workspace chooser, RTL-aware clinic header/navigation, high font scale adaptation with two-line nav labels, and improved 44 dp touch targets.
- Added a 96-case **manual-only** Android/iOS × Patient/Clinic × EN/Dari/Pashto × viewport/screen reader/offline/revocation matrix. All cases start NOT_RUN; real physical-device runs, screen reader passes and security/clinical release approvals have **not** been claimed.
- Acceptance: `docs/CLINIC-PHASE-32-NATIVE-ACCESSIBILITY-ACCEPTANCE.md`. Automated checks: `tests/clinic-phase-32-native-resume-accessibility.test.mjs`. Operator: `pnpm qa:mobile:accessibility:init` and `pnpm qa:mobile:accessibility:verify`.
- No new packages/migrations. PH19 legal, clinical, penetration, hosting, backup, accessibility, incident routing and reviewer signoffs still block real healthcare production. **PH19 NO-GO**.


## Clinic Phase 33 — Security, bounded readiness and safe shutdown (19 November 2026)

- Phase33 restricts native patient and clinic bearer requests to canonical relative API routes; rejects absolute and scheme-relative URLs, traversal, encoded path separators, fragments and control characters *before* attaching tokens.
- A single-flight `BoundedReadinessProbe` responds within 2.5s and returns 503 on database failures/timeouts without spawning concurrent SQL probes or falsely reporting healthy under prolonged outage. Public process `/health` and database `/ready` now send no-store.
- A `BoundedShutdown` coordinates SIGINT/SIGTERM: stop new requests (503 Retry-After), stop schedulers, drain in-flight HTTP and outbound mail worker, then close Postgres; forced drain after 20s and bounded DB close after 5s. HTTP header/request/keepalive and per-socket request limits are configured.
- Production account verification/reset and booking notification SMTP require STARTTLS if not implicit TLS; port 465 without secure SMTP is refused. Production origin parser now rejects IP literals and private/local/reserved hostnames.
- `pnpm qa:hardening` checks five real, no-auth GET endpoints for availability, database readiness, no-store, nosniff and unauthorized account/booking denial. CI runs this against actual PostgreSQL after migration. Automated stress/recovery tests in `tests/clinic-phase-33-hardening-recovery.test.mjs`.
- No package or DB schema changes, no PH19 approval switches changed, no access guards bypassed. Real physical device, production incident drill, clinical/privacy/accessibility, independent backup and hosted alert signoffs remain **NO-GO**.
- Acceptance report: `docs/CLINIC-PHASE-33-SECURITY-PERFORMANCE-ACCEPTANCE.md`.


## Clinic Phase 34 — Final engineering audit and release candidate (19 November 2026)

- **Proposed 34-phase engineering roadmap complete** after Phase34 CI validation and merge. This is *not* a clinical production launch, certification, or evidence-backed PH19 GO decision.
- Final source/CI contract covers Admin web, Clinic management web, Patient web, Patient/Clinic Expo native, secure auth and MFA, patient booking/idempotency, finance/clinical scopes, critical API infrastructure and PostgreSQL integration. `scripts/phase34-release-candidate.mjs --ci` fails on missing app routes, CI stages, release gate markers or PH19 controls.
- **P0 privacy fix:** mobile Patient and Clinic can no longer report a completed sign-out, new sign-in or workspace change if OS SecureStore bearer deletion fails. Sensitive views still unmount immediately, and role/tenant/MFA policies remain untouched.
- **P0 graceful drain fix:** `BoundedShutdown` now waits for **both** worker and HTTP handlers to settle using `Promise.allSettled`, preventing a single early error from closing Postgres while another handler is still persisting a booking or email state. Cleanup proceeds on scheduler stop errors and records non-clean exit statuses.
- Final regression tests: `tests/clinic-phase-34-final-audit.test.mjs`. CI performs the Phase34 source/CI audit after the real PostgreSQL backup/restore test; existing Phase29 tenant journey, Phase33 public hardening smoke and platform UI/browser/synthetic tests continue unchanged.
- Operator commands: `pnpm qa:release:ci` (structural only), `pnpm qa:release:review` (read-only 29/32 physical evidence aggregate), `pnpm qa:release:snapshot` (one redacted, non-overwriting local report). Human evidence remains under `.patient-acceptance`, never copied into CI.
- **Live Android/iOS physical MFA (32 cases), responsive/RTL/a11y (96 cases), independent legal/clinical/security/hosting/backup/alerts/access/penetration/sponsor reviews (nine controls), real production recovery and hosted incident drills are NOT VERIFIED.** The report always indicates `NO_GO_PENDING_INDEPENDENT_REVIEW`. Never set PH19 flags to override external approvals.
- Final acceptance: `docs/CLINIC-PHASE-34-FINAL-AUDIT-ACCEPTANCE.md`. After this milestone, manage deployment checks and future bug fixes as tickets, not an endless new phase number.


## SDW v9.1 Render + Neon rollout checkpoint — 12 December 2026 (NOT YET VERIFIED)

- **User policy:** Render for Admin/Clinic/Patient Next.js SSR web and shared API; existing Neon project `dentist` (`little-flower-55373632`), branch `production` (`br-proud-meadow-bey8pedf`), database `neondb` for PostgreSQL; web and mobile use Render API only. Do not use Render PostgreSQL or expose database credentials in client bundles.
- **Database read-only verified:** branch resumed from its archived Free idle state on connection; DB `neondb` is reachable on PostgreSQL 18, contains **22** recorded migrations, 2 auth accounts and 0 clinics at the time inspected. No schema/data migration or deletion performed. Free Neon project does NOT have HIPAA certification enabled.
- **Existing free Render services created (Ohio, GitHub `main`, auto-deploy off):** API `srv-dcedahk9v7es73amhjg0` at https://dandanlink-api-alisina.onrender.com; Admin `srv-dcedakmgekts73bgangg` at https://dandanlink-admin-alisina.onrender.com; Clinic `srv-dcedalugekts73bgar10` at https://dandanlink-clinic-alisina.onrender.com; Patient `srv-dcedan7f3r2c73cbi9d0` at https://dandanlink-patient-alisina.onrender.com. **None currently verified live.** Initial deploy builds failed due to Render's read-only `/usr/bin/pnpm` and `corepack enable`.
- **Proposed fix on GitHub main:** `render.yaml` pins Node 22.13.1 and uses `corepack pnpm` without `corepack enable`, SSR dynamic ports, Neon-only server `DATABASE_URL`, exact public API/web origins, generated Better Auth secret, SMTP secrets as manual entries, and all nine PH19 approvals false.
- **Render Blueprint created and planned, NOT APPROVED:** `exs-dcedbj6k1f9s739tomig`, `existingResources:adopt`, `autoSync:false`. The latest validated plan is https://dashboard.render.com/blueprint/exs-dcedbj6k1f9s739tomig/sync/exe-dcedbml9el5s73abt2i0, intended to change **four existing free services**, not create duplicates or a database. Required next action: user reviews/approves that exact plan, then privately configures `DATABASE_URL` and verified SMTP provider settings on Render API. Blueprint approval must be explicit after plan review. Do not claim live API/web deployment until actual deploy IDs, health, version and journeys pass.
- **Expo preparation only:** `apps/mobile/eas.json` created with Android preview APK profile and Render public URL; `apps/mobile/.env.example` uses Render HTTPS URLs. `expo-updates`, a verified Expo EAS project ID, native runtime/build and published OTA are **not configured/verified**. User Expo account and first signed APK required before regular OTA; do not invent EAS update commands or publication IDs.
- **Release boundary:** PHP19/PH19 healthcare pilot remains NO-GO. These Render/Neon Free resources are for synthetic nonclinical review only. Real clinical data handling requires all independent legal, clinical, privacy, security, hosting, backup, alert, access and physical device approvals. Initial infrastructure creation, source configuration and planning are NOT a completed hosted release.
- Deployment guide: `docs/RENDER-NEON-DEPLOYMENT.md`.

## SDW v10 Render + Neon deployment checkpoint — 12 December 2026

- Workflow superseded: **SDW v10** (Render-hosted Admin/Clinic/Patient SSR frontends and API; existing dedicated Neon PostgreSQL; GitHub main and full verification; Android signed Gradle CI by default when a new APK is genuinely required). This infrastructure-only request needs **no EAS Update**.
- Blueprint `exs-dcedbj6k1f9s739tomig` adopted the four existing free Render services. Corrected Corepack/npx toolchain issue; fixed code+Blueprint commit `5a50e00757a5eab06863733fff575440796b3a8c`.
- Verified Render **live** frontend deploys: Admin `dep-dcegqc59el5s73an0250`, Clinic `dep-dcegqc59el5s73an01pg`, Patient `dep-dcegqc59el5s73an026g`. Each uses `NEXT_PUBLIC_API_URL=https://dandanlink-api-alisina.onrender.com`. A full public browser check could not be made from the agent network; API-dependent journeys are therefore unverified.
- API deploy `dep-dcegqbt9el5s73an0180`: build success, runtime update failed due missing `DATABASE_URL` on Render; `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` also absent and required for strict production configuration. `BETTER_AUTH_SECRET` has been generated and should be preserved. All PH19 approvals stay false. No actual server integration test can pass yet.
- Existing Neon `little-flower-55373632` / `br-proud-meadow-bey8pedf` / `neondb`: read-only connection verified, 22 applied migrations, 2 existing auth accounts, 0 clinics. No migration or destructive action performed.
- **Release status:** **INCOMPLETE / BLOCKED — user must securely enter Neon DATABASE_URL and verified SMTP credentials into the existing Render API service Environment** (https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0), save/deploy and then request continuation. Do not ask for secrets in chat. Once configured, verify API `/ready`, SMTP flow, frontend API calls and synthetic role journeys; production healthcare approval still separate and NO-GO.
- For exact links and steps see `docs/RENDER-NEON-DEPLOYMENT.md`. Local project folder: `D:\\projects\\dentist` (not for tracked credentials).

## Gmail sender selection for Render Free — 12 December 2026

- Owner chose **Gmail**, not Brevo. Render Free blocks outbound SMTP ports 25/465/587; use Gmail API over **HTTPS** with `MAIL_TRANSPORT=gmail-api`, retaining legacy SMTP code for existing local/test setups.
- Source: `apps/api/src/gmail-api.ts` exchanges a private OAuth refresh token for access tokens and sends RFC-compliant MIME through `gmail.googleapis.com` HTTPS. Both account mail (`mail.ts`) and opted-in booking notification worker (`booking-notifications.ts`) use this mode. Scope is only `gmail.send`, not full mailbox access. Production preflight validates configured Gmail credentials. Synthetic mocked network tests in `tests/gmail-api-mail.test.mjs`; no real mail sent by CI.
- Render Blueprint `render.yaml` selects Gmail API and declares four private keys: `GMAIL_FROM`, `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN`. **Do not commit or reveal values.** Existing `BETTER_AUTH_SECRET` unchanged. `DATABASE_URL` remains required for existing pooled Neon `neondb`.
- Human-only task: owner creates/authorizes Gmail OAuth client and refresh token in Google Cloud/Google OAuth Playground, securely saves those keys and pooled Neon `DATABASE_URL` in Render API environment. Use a Personal audience if available for dedicated personal sender (not External Testing tokens with 7-day expiry). Follow `docs/RENDER-NEON-DEPLOYMENT.md`.
- No change to Neon schema/data or Render frontend code. API not confirmed live until secrets saved, successful deploy, live `/ready`, synthetic email send, browser flows. No EAS Update or Android APK build for server-only email transport. Healthcare pilot remains explicitly **NO-GO**.

## Provider decision: Brevo Free transactional HTTPS — 12 December 2026

- Supersedes the previous **Gmail** option in this project's chronology. Owner selected **Brevo Free** for transactional email. No paid plan authorized. Cap approximately **300 email sends per day** across plan; excess transactional traffic can queue.
- API now supports `MAIL_TRANSPORT=brevo-api` using Brevo HTTPS v3 with required server-only `BREVO_API_KEY` (API key, not SMTP key) and `BREVO_SENDER_EMAIL` (verified sender). Both account mail and consent-controlled appointment notifications use the same transport. Existing SMTP fallback kept for explicit local/legacy settings; Gmail OAuth runtime and test removed.
- Updated `render.yaml`, `.env.example`, production config, safe mocked HTTP tests, and `docs/RENDER-NEON-DEPLOYMENT.md`. No Neon schema changes, and no mobile bundle update / APK build.
- User-only configuration: Brevo account and sender verification + copy secret v3 API key and pooled `production/neondb` `DATABASE_URL` directly into existing Render API Environment. Preserve generated `BETTER_AUTH_SECRET`, all PH19 false. Then recheck Render API deployment, /ready, synthetic mail delivery, three frontends, Neon persistence. Not a clinical production release.

## SDW v10 email provider switch — Resend Free (12 December 2026)

- Latest user instruction selects **Resend** instead of Brevo; earlier Gmail and Brevo switches remain only as historical notes. `MAIL_TRANSPORT=resend-api` sends HTTPS `POST https://api.resend.com/emails` for account verification/recovery and opted-in booking email; no SMTP ports or new SDK. The booking notification worker supplies an idempotency key per queued notification to avoid duplicate sends on retry. Legacy explicit SMTP transport remains for other environments.
- `render.yaml` now expects private `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (verified domain sender). **Do not store values in the repository.** Pooled Neon `DATABASE_URL` still must be entered privately. Render API retains generated `BETTER_AUTH_SECRET`; all PH19 approval gates remain false.
- `tests/resend-api-mail.test.mjs` covers offline provider mock, errors, and production config. See `docs/RENDER-NEON-DEPLOYMENT.md` for exact setup and safe completion tests. No data migrations, web client code changes, EAS Update, or APK build for this server-only switch.
- Resend Free is capped at 3,000 emails/month and 100/day. Real sending to arbitrary user mailboxes requires a sender domain owned and verified by the user. Domain/DNS, API key and Render/Neon private connection are user-only blockers. Email provider success and real inbox arrival not yet verified.

## Email provider decision — Mailjet Free (12 December 2026)

- User has no domain and explicitly chose **Mailjet** so real account verification emails can be sent. Supersedes earlier Gmail/Brevo/Resend configurations. Mailjet supports individual email address verification by inbox link, including Gmail addresses, but warns Gmail as sender can be flagged spam or not delivered (DMARC) and account approval may be required. Free cap 6,000 emails/month, 200/day.
- API `MAIL_TRANSPORT=mailjet-api` uses v3.1 HTTPS Basic Auth (private `MAILJET_API_KEY` + `MAILJET_SECRET_KEY`), activated sender `MAILJET_SENDER_EMAIL`, and existing secure single-recipient account mail and consent-controlled booking outbox. Mailjet `CustomID` aids tracing but does not prevent duplicates after ambiguous send outcomes. Prior Resend source+test removed; explicit SMTP fallback retained. Safety gates remain false.
- Render API must receive three Mailjet env keys and existing pooled Neon `DATABASE_URL`, with generated `BETTER_AUTH_SECRET` preserved. No new Render resources/database/migrations; frontend links continue at existing URLs. Only real sender verification and synthetic delivered test can confirm mail operation. See `docs/RENDER-NEON-DEPLOYMENT.md`.

## Gmail API restored as final chosen mail transport — 12 December 2026

- User explicitly selected **Gmail API** because they own no domain and other email services imposed sender-domain or phone-verification requirements. Gmail is authorized by the sender's own Google account, not by domain authentication. Supersedes earlier experimental Brevo, Resend and Mailjet choices.
- API selected `MAIL_TRANSPORT=gmail-api` with `apps/api/src/gmail-api.ts` OAuth2 refresh and Gmail `users.messages.send` HTTPS/MIME; account verification and recovery links plus opt-in booking notifications use it. Legacy SMTP fallback retained for explicit local use. Request only `gmail.send` scope, no read/delete permissions. Source and tests for Mailjet removed. No third-party email API keys needed.
- Render API secret-only configuration: `GMAIL_FROM`, `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN`, plus pooled Neon `DATABASE_URL` for existing production/neondb. Preserve generated `BETTER_AUTH_SECRET`, all clinical PH19 approval flags false. Google OAuth Personal audience if available; External Testing refresh tokens for gmail.send normally expire in 7 days. Operator must authorize their own account; don't paste private keys in chat.
- Full rollout requires GitHub CI, Render API deploy health and independent synthetic inbox receipt. Server-only code changes; **no mobile EAS Update or APK**; no Neon migration. See `docs/RENDER-NEON-DEPLOYMENT.md`.

## Phase 35 — Architecture & Security Audit, 12 December 2026

- This audit is source/database read-only and changes only versioned policy documentation/tests; no live role, subscription, clinic, patient data, Render config, Neon migration or Android binary change.
- Approved next role model: Platform Admin, Clinic Owner, Dentist, Receptionist (including cashier duties), Dental Assistant, Patient. No Manager, independent Cashier or Platform Support Agent privileged role. Registered User is identity-only.
- Approved owner lifecycle: verified applicant -> clinic ownership application -> explicit Platform Admin approve/reject -> if approved select an available no-payment subscription plan -> atomically activate clinic-scoped Owner membership. Rejection never grants role; no payments/refunds in the new flow.
- Clinic Owner issues expiring one-time staff username/password to Dentist, Receptionist and Assistant; employees must change both credentials on first login. Backend authorizes every clinic/patient/clinical resource; owner is not automatically a clinician.
- Verified baseline GitHub main 6c5b66d; Neon project little-flower-55373632 / production branch br-proud-meadow-bey8pedf / neondb with 22 applied migrations, 2 account rows and 0 clinic/subscription/membership/invoice rows at the SELECT-only audit. Existing apps: admin-web, clinic-web, patient-web and combined patient/clinic Expo code currently packaged as com.dandanlink.patient. New Clinic package is PLANNED, not yet installed.
- Findings and 35-46 remediation: docs/CLINIC-PHASE-35-ARCHITECTURE-SECURITY-AUDIT.md; approved target contract: docs/CLINIC-PHASE-35-ROLE-CONTRACT.json; spec-only contract test: tests/clinic-phase-35-policy-contract.test.mjs. Actual role/security behavior remains unchanged in Phase 35; PH19 clinical release remains NO-GO.
