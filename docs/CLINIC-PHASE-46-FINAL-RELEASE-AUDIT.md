# Phase 46 — Final engineering release audit

Scope: approved six-role, no-payment ownership, managed staff first login, separate mobile targets and tenant isolation (Phases 35–45). Baseline: 70db26b74f430e1e2b9e8efd3382018bb71a61c6. Engineering review only; clinical production/pilot remains NO-GO_PENDING_INDEPENDENT_REVIEW. No approval switches are changed.

## Findings and changes
- The production health-write guard previously matched only lowercase paths while Express routing is case-insensitive. Match the full protected route prefix case-insensitively and keep deny-by-default behavior when any approval is absent.
- Apply private no-store response headers to mixed-case private paths as well.
- Add executable regression tests for all protected route families and mutation methods, mixed-case paths, every individual missing or malformed release approval, the exact approved role/surface matrix and the production isolation of legacy integration fixtures.
- No schema or mobile source/native change is needed; migration 0025 from Phase 45 remains authoritative. Do not rebuild review APKs solely for server-only changes. Phase 45 signed review packages remain the candidate device artifacts; no EAS OTA or store release implied.

## Release acceptance evidence
- Require exact main commit CI: unit tests, typecheck, builds, four native JS exports, strict role and tenant HTTP integration, disposable PostgreSQL migration and restore drill. The previous Phase 45 CI is historical evidence only.
- Verify Render deployment of the changed API, and verify unchanged admin/clinic/patient web services still live. Verify production migration 0025 metadata and no patient data in audit output.
- Use only synthetic accounts and data for testing. Device install/acceptance, production backup restore, independent penetration test, legal/privacy, clinical, hosting and all other PH19 controls require genuine evidence outside this repository. No code-only audit authorizes real patient data.
- Existing Android review APKs: workflow 49109789547, separate patient/clinic package IDs, fresh review signing keys; device installation is not established by CI.
- All engineering checks must be supported by actual CI/deployment results, not by this document. External review remains distinct from software delivery.
