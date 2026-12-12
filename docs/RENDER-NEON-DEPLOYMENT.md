# DandanLink — SDW v9.1 Render + Neon rollout (December 12, 2026)

## Intended architecture

- Admin: https://dandanlink-admin-alisina.onrender.com — Render Node Web Service `srv-dcedakmgekts73bgangg`
- Clinic: https://dandanlink-clinic-alisina.onrender.com — Render Node Web Service `srv-dcedalugekts73bgar10`
- Patient web: https://dandanlink-patient-alisina.onrender.com — Render Node Web Service `srv-dcedan7f3r2c73cbi9d0`
- API: https://dandanlink-api-alisina.onrender.com — Render Node Web Service `srv-dcedahk9v7es73amhjg0`
- Database: Existing Neon project `dentist` (`little-flower-55373632`), default `production` branch (`br-proud-meadow-bey8pedf`), database `neondb`. Existing migrations: **22**. No Render Postgres. Never reset existing database records as a troubleshooting shortcut.
- These services were initially created on **Render Free** in Ohio. Free web instances sleep after inactivity, have shared workspace compute-hour limits, and are for synthetic review, **not real clinical production**. Upgrade only with explicit cost approval and independent healthcare compliance reviews.

## Configuring existing Render services

`render.yaml` describes the four existing service names, **using Blueprint adoption**, not new duplicate service creation. The initial Render direct-create settings used `corepack enable`, which failed with `EROFS: read-only file system, unlink '/usr/bin/pnpm'`. The Blueprint fixes this by using **`corepack pnpm` without `corepack enable`**, pins Node 22.13.1, aligns each Next.js app with its dynamic `PORT`, and configures the API `/ready` health check.

**Do not apply a new Blueprint with `create_new`:** adopt existing services and inspect its exact sync plan. Approval is required before that plan changes live Render resources. Keep automatic deployments off while production credentials/initial integration are incomplete. Later enable `checksPass` per service after the build, security and rollout gate have been verified.

### Required secret settings — enter directly in Render, NEVER in source or chat

On the **DandanLink API service** at https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0 -> Environment, configure:

| Key | Purpose |
| --- | --- |
| `DATABASE_URL` | Existing Neon `dentist` -> `production` -> `neondb` Postgres TLS connection string, `sslmode=require` or stronger. Use Neon connection details, not Render PostgreSQL. Secret; never paste into chat. |
| `BETTER_AUTH_SECRET` | Render `generateValue: true` on first Blueprint adoption; at least 32 random bytes, do not rotate after real accounts exist without session invalidation plan. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURE` | Verified transactional SMTP for signup, password recovery, notifications and staff invitations. TLS enforced. Port 587 with STARTTLS: `SMTP_SECURE=false`. Port 465 with implicit TLS: `SMTP_SECURE=true`. Secrets only on API. |

Public safe environment keys `API_BASE_URL`, `ADMIN_WEB_URL`, `CLINIC_WEB_URL`, `PATIENT_WEB_URL` and each frontend's `NEXT_PUBLIC_API_URL` point to the exact Render URLs in `render.yaml`. Browser authentication uses separate exact allowed origins; no need to connect web directly to Neon. No user/password, Neon URI or `BETTER_AUTH_SECRET` belongs in `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*`.

**Critical patient safety:** Keep `NODE_ENV=production`, `DEV_SKIP_EMAIL_VERIFICATION=false`, and `PH19_PILOT_RELEASE_ENABLED=false`, with all nine independent approvals false. The clinical patient-write gate is deliberately fail-closed, even on free review services. Do not enter real patient data on noncompliant/free review hosting. The existing Neon project reports `settings.hipaa=false`; do not treat Free plans and a green build as compliant healthcare hosting.

## Deploy order after secrets and Blueprint adoption

1. Confirm the intended Neon database identity, current migration ledger and backups. Do not run production migrations automatically merely because a build succeeded. Review `pnpm db:migrate` against target before additive changes; **no new migration is required for this hosting-only change**.
2. Trigger or allow **one** API deploy from verified GitHub `main`. Wait for its health path `/ready` to return `status: ready` and `/v1/public/status` to report `product: DandanLink` and `pilotReleaseEnabled: false`.
3. Deploy the three web services; confirm HTTPS home/login routes, refreshes, exact source revision, and no browser request to `localhost:4000`. Test a synthetic verified-email account against API and Neon, never with real patient data.
4. Run `pnpm qa:hardening` and `pnpm qa:pilot` with `DANDANLINK_CHECK_API_URL` set to the Render API. Observe safe 401s for protected endpoints and check Neon persistence using synthetic data only.
5. Verify the API revision matches current `main`; record Render deploy IDs, URLs and independent API ready checks. Preserve original services until a controlled release is verified.

## Mobile / EAS review

- `apps/mobile/eas.json` prepares an internal Android `preview` APK profile and uses `https://dandanlink-api-alisina.onrender.com` as the public API.
- `apps/mobile/.env.example` documents the same API, patient web and clinic web URLs. EAS Update's **preview environment** must also contain those `EXPO_PUBLIC_*` values, since build-profile settings do not necessarily apply to OTA publishing.
- The mobile repository currently has no verified `expo-updates` installation, EAS project ID, native runtime or published compatible standalone APK. **Do not claim OTA or independent device deployment is ready.** Use an authenticated Expo account to run `eas init`, install/configure `expo-updates` using the package manager and verified SDK compatibility, `eas update:configure`, set EAS preview environment values, then build the first preview APK. Avoid EAS Update until a compatible installed build exists.
- The exact Expo project association, signing identity, and first Android build may require user account interaction. Existing Expo Go sessions are not equivalent to standalone installed EAS builds.

## Current evidence and remaining blockers

The four free Render services are created, but their **initial builds failed** (incompatible `corepack enable` on Render). `render.yaml` contains the corrected commands, and Blueprint adoption/approval is required to update their settings. The API has no production SMTP credentials or Neon password in Render yet, and therefore is **not live**. The Neon database and 22 migrations were confirmed by read-only connection (branch resumed from archived to ready on connection), without resetting records.

This is a **nonproduction infrastructure review**; it does not authorize a healthcare pilot. The existing `docs/PH19-PILOT-RUNBOOK.md` remains the source of nine independent launch approvals and retains an unconditional NO-GO until independently verified evidence exists.
