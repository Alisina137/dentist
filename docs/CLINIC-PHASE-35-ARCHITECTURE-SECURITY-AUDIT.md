# DandanLink Phase 35 — Architecture & Security Audit

Date: 12 December 2026. Scope: architecture, threat-model baseline and migration design only.
Workflow: SDW v10. Source baseline: GitHub main 6c5b66d9da91d6bafa28f6de4e657e81fea35291.
Target authority: user's latest six-role, no-payment, admin-approved clinic ownership policy.
Machine-readable approved target: docs/CLINIC-PHASE-35-ROLE-CONTRACT.json.
IMPORTANT: This document specifies the TARGET. It does not assert that the live API already enforces these rules.

## 1. Verified inventory

- GitHub: Alisina137/dentist; pnpm 10.27.0, Node 22, Next.js, Express/Better Auth, Drizzle/PostgreSQL, Expo SDK 57.
- apps/admin-web: platform admin web. apps/clinic-web: clinic web. apps/patient-web: patient web.
- apps/api: central HTTPS API, session handling, tenant-scoped routers and background notification delivery.
- apps/mobile: existing Expo project, Android application ID com.dandanlink.patient. The existing code contains BOTH NativeClinicApp and patient screens behind a workspace selector; it is NOT two independent installed Android packages.
- Target mobile distribution: one Clinic app for owner, dentist and assistant, and one Patient app for patient. Receptionist and Platform Admin are web-only.
- Four existing Render Free web services: dandanlink-api-alisina, dandanlink-admin-alisina, dandanlink-clinic-alisina, dandanlink-patient-alisina; all use the shared Render API. The existing Neon database is the only server database.
- Neon verified using SELECT-only on project little-flower-55373632, branch br-proud-meadow-bey8pedf, database neondb: 22 migrations, two auth_users, zero clinics, zero clinic_memberships, zero clinic_subscriptions and zero platform_subscription_invoices at audit time. Do not identify these two users or infer their roles.
- Existing CI (.github/workflows/ci.yml) runs Node unit tests, typecheck, three Next.js builds, Expo Android/iOS bundles and live PostgreSQL integration/security tests. This audit adds policy-contract checks but does not replace endpoint-level security testing.
- Existing Render runtime was previously verified live for the API; this is an inventory record, not approval to process patient health data.

## 2. Final role and channel model

| Role | Admin web | Clinic web | Patient web | Clinic mobile | Patient mobile | How granted |
| --- | --- | --- | --- | --- | --- | --- |
| Platform Admin | Yes | No | No privileged clinic operations | No | No | Trusted bootstrap and MFA |
| Clinic Owner | No | Yes | Patient identity may coexist | Yes | Only if separately patient-authorized | Approved application followed by plan selection and atomic activation |
| Dentist | No | Yes | Patient identity may coexist | Yes | Only if separately patient-authorized | Owner provisioning and separate professional clinical authorization |
| Receptionist | No | Yes | Patient identity may coexist | No | Only if separately patient-authorized | Owner provisioning; includes former cashier duties |
| Dental Assistant | No | Yes | Patient identity may coexist | Yes | Only if separately patient-authorized | Owner provisioning, restricted assigned tasks |
| Patient | No | No clinic operations | Yes | No | Yes | Public registration and patient onboarding |

A normal Registered User is an IDENTITY STATE, not a seventh privileged role. Identity, patient profile, clinic membership, clinical professional verification and access capabilities are distinct objects. Possessing two legitimate contexts never automatically transfers permissions between them.

## 3. Owner application and subscription target

1. A registered email-verified identity submits a clinic-ownership application with necessary clinic details, attestation and protected evidence. It remains unprivileged.
2. The applicant may view their own submitted/needs-info/rejected state; the Platform Admin may review all applications only after strong, MFA-verified authentication.
3. Admin approves, rejects or requests information, with transactionally recorded decision, reason, reviewer, timestamps and immutable audit. The applicant cannot submit their own approval or change approval fields.
4. Approval changes the application to approved_pending_plan only. It DOES NOT create an active Clinic Owner membership and DOES NOT authorize staff/clinical access.
5. Only the approved applicant may choose an active available plan; server transaction checks approval again, reserves its one-time activation, creates or links the clinic, creates a clinic-scoped Owner membership and activates no-payment subscription entitlements. Duplicate activation/replay must not duplicate a clinic.
6. A rejected application never creates an Owner membership; reapplication requires a new controlled review path, not client-edited status.
7. NO payment provider, invoice request, receipt upload, refund, card collection or payment confirmation is involved in this new path. Plan selection determines features, limits and duration; it is not evidence of payment. Existing historic invoice and billing data, if any, are retained read-only for audit/legal retention rather than deleted.
8. Subscription expiry or suspension must remove operating entitlements without deleting clinic data or changing the authenticated user's identity.

Target state transitions: draft -> submitted -> needs_info -> submitted, submitted -> rejected, submitted -> approved_pending_plan -> activated. Repeated approval, concurrent activation and stale state changes must be rejected or safely idempotent. No direct registered -> owner transition.

## 4. Staff provisioning and login contract

- The active Clinic Owner alone provisions dentist, receptionist or assistant membership for their own approved clinic, within plan limits.
- Employee receives securely generated temporary username and password through an owner-controlled, one-time handoff. Server stores hashes, expiry and activation state; no plaintext logging and no permanent display to owner.
- Authentication accepts temporary credentials only for restricted first-login setup; MUST reject every operational endpoint until the employee changes BOTH username and password (and completes required verification/MFA).
- Rotate session IDs and invalidate temporary credentials atomically on successful setup. No re-use, shared usernames, password retrieval, user-supplied staff role or self-registration privilege escalation.
- Owner can suspend, revoke or reset access using MFA step-up. Revocation invalidates prior web/mobile sessions. Critical operations require audit records.
- A dentist's account and valid clinic membership do not imply verified professional credentials or authorization to sign a clinical encounter.
- If user also has a patient profile, the patient context remains limited to self or explicitly released information; it does not inherit the clinic staff role.

## 5. Evidence-backed findings and severity

| ID | Severity | Current source | Observed drift / threat | Planned correction |
| --- | --- | --- | --- | --- |
| F35-01 | Critical design | apps/api/src/phase02.ts: POST /clinics | Creates clinic and active role owner before any admin approval. Role leakage may occur if later endpoints check membership only. | Phase 36/37/39 separate applicant from owner and grant only after approval + plan activation. |
| F35-02 | High | apps/api/src/phase02.ts: /clinics/:id/submit and /admin/invoices/:id/decision | Submission starts trial subscription; activation and payment confirmation are currently separate, contrary to no-payment approval-first flow. | Phase 39 no-payment activation and historic ledger preservation. |
| F35-03 | High | apps/api/src/staff-access.ts | Staff roles owner, manager, dentist, receptionist, assistant, cashier still exist. Client role must not be authoritative. | Phase 40 remove legacy privileges; migrate data safely. |
| F35-04 | High | apps/api/src/ops-access.ts | Active platform_support_agents can receive privileged support workspace access. | Phase 40 disable and preserve historical support audit, no public support-agent role. |
| F35-05 | High | apps/api/src/staff-invitations.ts | Invite-by-email + accept route; no owner-issued expiring username/password and enforced first-login rotation. | Phase 41 and Phase 42 gated provisioning, credential hygiene and recovery. |
| F35-06 | Critical design | apps/api/src/clinical-router.ts: clinician() | Owner or Manager with clinicianEnabled can be treated as clinician; changing role or setting a boolean can grant clinical actions without required separate professional verification. | Phases 40/45, prohibit automatic clinical power; require verified credentials, clinic assignment and record-scoped access. |
| F35-07 | High | apps/api/src/staff-invitations.ts | Dentist invitation acceptance sets clinicianEnabled when role=dentist, potentially bypassing clinical verification. | Phase 45 separate verified clinician-grant process. |
| F35-08 | High | apps/mobile/App.tsx and apps/mobile/native-clinic.tsx | One Expo patient package includes selectable Clinic workspace and legacy signup/manager/cashier UI; mobile surface policy not yet enforceable by packaged app identity. | Phases 43/44 separate distribution, server-verified workspace and allowed roles. |
| F35-09 | High | apps/api/src/phase02.ts and apps/api/src/auth.ts | Self-service signup followed by clinic creation is permitted for a normal user; account vs membership/plan gates need a single authoritative server lifecycle. | Phases 36-42 prohibit actor-controlled role assignment. |
| F35-10 | High | apps/api/src/clinical-router.ts, patient-account-router.ts and numerous tenant routers | Tenant protections exist, but must be systematically proven for every object, file, search and relation and every archived/revoked membership; patient access must not imply clinical rights. | Phase 45 two-clinic negative HTTP tests, database transaction and Row-Level Security feasibility review. |
| F35-11 | Medium | apps/mobile/eas.json and app.json | Preview EAS profile exists but two independent signed Clinic/Patient APK identities, distribution, signing, native runtime and OTA verification are not established. | Phase 44 preserve patient app identity; prepare clinic package without breaking installed patient builds. |
| F35-12 | Release gate | Render/Neon Free and PH19 readiness switches | Review deployment is not a healthcare production authorization. Clinical/legal/security/backup/hosting/physical device signoffs remain outstanding. | Phase 46 keep NO-GO until evidence-backed external approvals. |

Severity describes the risk of unsafe future implementation; it does NOT assert a confirmed current exploit or historical data leak. F35-01/F35-06 should be resolved before real clinic use.

## 6. Data model and migration strategy (Phase 36)

- Introduce immutable application IDs, verified applicant user ID, review states, evidence records, reviewer and timestamps. Never set auth_users global role from a signup form.
- The existing clinics.owner_user_id and clinic_memberships.owner entries continue to represent ACTIVE OWNERS only. Preserve old records and foreign keys through an additive, reversible rollout.
- Implement activation as one serializable or row-locked DB transaction with unique constraints on the application activation and clinic membership; use idempotency keys and explicit stale-version checks.
- Existing legacy Manager is NOT automatically promoted to Owner (that would escalate privileges). Hold for approved platform/clinic owner reconciliation.
- Legacy Cashier is NOT silently upgraded with receptionist scheduling powers. Reconcile per employee with owner confirmation and constrained permissions, preserving historic transactions.
- Existing Support Agents are revoked as privileged access without deleting security/audit history.
- Avoid dropping old columns, invoices, migrations or users in the first release. Deploy compatibility-aware API and data transitions before removing legacy client routes; retain rollback plan.
- No production data modification, schema migration or Android signing update belongs to Phase 35 itself.

## 7. Authorization design and negative test matrix (Phases 40, 42, 45)

Authn: verified identity from Better Auth on server; admin bootstrap only; HTTP-only secure cookies for web; native bearer sessions in OS secure storage.
Authz: derive active workspace and clinic membership on every protected operation; deny by default. Never trust role, clinicId, ownerUserId or clinicianEnabled supplied by clients.
Resource scope: enforce authorized clinic and patient/encounter ownership in the same database query. Add RLS as defense in depth after evaluating pooled connections, session tenant context and bypass rights; not a substitute for API checks.
MFA: admin mandatory; owner-sensitive staff grants, plan changes and credentials require step-up; privileged dentist actions should have strong account protections.
Clinical: require verified professional status and explicit authorization to sign chart/encounter; assistant only limited assigned tasks. Patient, receptionist, owner and admin get no routine clinical chart access simply by possessing their role.
Controls: protect from IDOR, multi-tenant filtering bugs, confused-deputy context switching, role escalation, replayed approvals, race conditions, use-after-revoke, cross-origin session abuse, stale caches and cross-user offline mobile data.

Minimum two-clinic synthetic acceptance:
- Patient account denied Clinic A or B staff and clinical endpoints, including a forged role, URL and body.
- Applicant in submitted/rejected/approved_pending_plan denied owner dashboard, plan-independent staff creation and clinical access.
- Approved_pending_plan applicant may pick a plan exactly once but cannot pre-create staff or edit other applicants' drafts.
- Clinic A dentist denied Clinic B encounter/chart/file; denies unassigned Clinic A encounter.
- Dentist without verified professional standing cannot sign; owner with unverified clinicianEnabled cannot sign.
- Receptionist may check-in/invoice as authorized but cannot read chart/clinical notes; cannot access mobile clinic workspace.
- Assistant limited to explicitly assigned tasks and draft restrictions; cannot sign.
- Owner A cannot manage Clinic B or create privileged roles except allowed staff in A.
- Legacy Manager/Support/Cashier cannot self-promote, bypass transitions or keep stale privileged sessions.
- Suspended, removed or expired staff membership blocked immediately on API and old mobile/web tokens.
- Replay one-time credentials, expired credentials, duplicate user names and concurrent first-login redemption all fail closed.
- Patient record release respects consent, guardianship and recipient and does not expose unreleased charts.
- Attack tests cover direct API paths, ID substitutions, concurrent requests, read paths, error responses, audit logging and mobile UI deep links.

## 8. Phase ownership and release gates

35 Audit and approved target contract, without modifying runtime authorization.
36 Additive database / state migration and compatibility.
37 Applicant submission and tracking UI/API.
38 Admin review and approval API/web, alerts and audit.
39 No-payment plan selection and atomic activation; retire new invoice flows.
40 Six-role authorization and reviewed legacy role reconciliation.
41 Owner-provisioned staff accounts and temporary credentials.
42 First-login rotation, MFA/session/recovery and forbidden-route denial.
43 Web app journeys and RTL/LTR, accessibility, error/empty states.
44 Independent Android patient and clinic distributions with verified native identity.
45 Clinical, patient, tenant and storage isolation with two-clinic adversarial integration tests.
46 Full test/release evidence; independent clinical/legal/security approval remains external.

Review gates: policy-contract unit checks can run now; later actual API/migration/device checks must demonstrate server enforcement. No patient health data may be entered on free/unapproved hosting. Document-only Phase 35 does not require Render redeploy, DB migration, EAS update or APK rebuild because it does not alter runtime assets, schema or app bundle.

## 9. Phase 35 acceptance

- [x] Remote main code and current CI inventory inspected.
- [x] Neon database/22-migration baseline audited read-only.
- [x] Actual clinic registration, subscription, role grant, clinical clinician(), staff invitation and mobile source inspected.
- [x] Approved six-role, channel, applicant and no-payment model recorded as versioned machine-readable contract.
- [x] Threats and Phase 36-46 remediation ownership documented with safety constraints.
- [x] CI-compatible contract tests added (they validate policy specification, NOT the current runtime).
- [ ] GitHub main commit / full CI successful: capture from GitHub Actions after this document is authored.
- [ ] Independent healthcare clinical/legal/privacy/security approval: EXTERNAL, not part of engineering audit; PH19 NO-GO.

The Phase 35 audit can be COMPLETE with a verified main commit and CI without falsely declaring Phase 36-46 changes implemented. Keep privileged user and real patient workflows unlaunched until enforcement and external gates are satisfied.
