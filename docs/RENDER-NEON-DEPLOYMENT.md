# DandanLink — SDW v10 Render + Neon rollout (December 12, 2026)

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
| `MAIL_TRANSPORT` | `gmail-api` on Render Free. Gmail HTTP API sends via HTTPS 443, not blocked Gmail SMTP 465/587. |
| `GMAIL_FROM` | Gmail address that grants OAuth consent and sends the account/appointment messages. |
| `GMAIL_OAUTH_CLIENT_ID` | Google Cloud OAuth client ID for the Gmail sender. |
| `GMAIL_OAUTH_CLIENT_SECRET` | Private Google Cloud OAuth client secret. |
| `GMAIL_OAUTH_REFRESH_TOKEN` | Private OAuth refresh token with the **gmail.send** scope; do not use Gmail account password or App Password. |

Public safe environment keys `API_BASE_URL`, `ADMIN_WEB_URL`, `CLINIC_WEB_URL`, `PATIENT_WEB_URL` and each frontend's `NEXT_PUBLIC_API_URL` point to the exact Render URLs in `render.yaml`. Browser authentication uses separate exact allowed origins; no need to connect web directly to Neon. No user/password, Neon URI or `BETTER_AUTH_SECRET` belongs in `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*`.

**Critical patient safety:** Keep `NODE_ENV=production`, `DEV_SKIP_EMAIL_VERIFICATION=false`, and `PH19_PILOT_RELEASE_ENABLED=false`, with all nine independent approvals false. The clinical patient-write gate is deliberately fail-closed, even on free review services. Do not enter real patient data on noncompliant/free review hosting. The existing Neon project reports `settings.hipaa=false`; do not treat Free plans and a green build as compliant healthcare hosting.

## Deploy order after secrets and Blueprint adoption

1. Confirm the intended Neon database identity, current migration ledger and backups. Do not run production migrations automatically merely because a build succeeded. Review `pnpm db:migrate` against target before additive changes; **no new migration is required for this hosting-only change**.
2. Trigger or allow **one** API deploy from verified GitHub `main`. Wait for its health path `/ready` to return `status: ready` and `/v1/public/status` to report `product: DandanLink` and `pilotReleaseEnabled: false`.
3. Deploy the three web services; confirm HTTPS home/login routes, refreshes, exact source revision, and no browser request to `localhost:4000`. Test a synthetic verified-email account against API and Neon, never with real patient data.
4. Run `pnpm qa:hardening` and `pnpm qa:pilot` with `DANDANLINK_CHECK_API_URL` set to the Render API. Observe safe 401s for protected endpoints and check Neon persistence using synthetic data only.
5. Verify the API revision matches current `main`; record Render deploy IDs, URLs and independent API ready checks. Preserve original services until a controlled release is verified.


## Gmail sender setup (SDW v10, Gmail API HTTPS)

Render Free blocks Gmail's normal SMTP ports 465 and 587. The selected `MAIL_TRANSPORT=gmail-api` uses Google's **HTTPS Gmail API**, not SMTP; a Gmail App Password in `SMTP_PASSWORD` would **not** work. Both account verification/recovery and opted-in booking-status notifications use the new transport. It never sends clinical notes or records. Existing SMTP behavior remains available only for explicit `MAIL_TRANSPORT=smtp` deployments.

1. Open https://console.cloud.google.com, create/select a Google Cloud project intended for your Gmail sender, and **enable Gmail API**. In Google Auth Platform, if available for a new project, select the **Personal** audience for a sender owned by your own Google Account. Google says Personal grants only the creating account and avoids External Testing's seven-day refresh-token expiry. If Personal is unavailable, use a suitable External **In production** OAuth setup and follow Google's consent/verification requirements; External Testing refresh tokens for `gmail.send` expire in seven days. Do not bypass account policy.
2. Create a Google OAuth 2.0 client. For Google OAuth 2.0 Playground authorization, a **Web application** client may use redirect URI `https://developers.google.com/oauthplayground`. Register that exact URI on the client. Use a fresh Gmail sender account where practical, and store its private client ID and secret privately.
3. Open https://developers.google.com/oauthplayground. In its settings enable **Use your own OAuth credentials**, enter your client ID and secret privately in Google's Playground, select only `https://www.googleapis.com/auth/gmail.send`, authorize with the **same Gmail sender account** and request offline access. Exchange the code for tokens; copy its **refresh token** privately. Do not paste the client secret, refresh token or access token in chat, issue trackers or files. Never grant `https://mail.google.com/` (full mailbox access) merely to send mail.
4. Open https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0 → Environment. Save **`DATABASE_URL`** (pooled existing Neon production `neondb`, SSL), **`MAIL_TRANSPORT=gmail-api`**, **`GMAIL_FROM`** (the sender Gmail address), **`GMAIL_OAUTH_CLIENT_ID`**, **`GMAIL_OAUTH_CLIENT_SECRET`**, and **`GMAIL_OAUTH_REFRESH_TOKEN`**. The existing `BETTER_AUTH_SECRET` stays unchanged. No SMTP host, user, password or port is needed for Gmail API. Save and deploy the API once.
5. Verify `GET /health`, `GET /ready`, `GET /v1/public/status` and end-to-end synthetic email delivery to a mailbox you control. An HTTP 200 from `/ready` only establishes DB-backed API readiness, **not** Gmail authorization or email delivery. Inspect logs without dumping message bodies or tokens. The same private account can be used only for a development review, subject to Gmail sending quotas, policy and healthcare compliance restrictions.

Google documentation: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send ; https://developers.google.com/workspace/gmail/api/auth/scopes ; https://support.google.com/cloud/answer/15549945 . Render restriction: https://render.com/articles/can-i-send-email-over-smtp-from-render .

## Mobile / EAS review

- `apps/mobile/eas.json` prepares an internal Android `preview` APK profile and uses `https://dandanlink-api-alisina.onrender.com` as the public API.
- `apps/mobile/.env.example` documents the same API, patient web and clinic web URLs. EAS Update's **preview environment** must also contain those `EXPO_PUBLIC_*` values, since build-profile settings do not necessarily apply to OTA publishing.
- The mobile repository currently has no verified `expo-updates` installation, EAS project ID, native runtime or published compatible standalone APK. **Do not claim OTA or independent device deployment is ready.** Use an authenticated Expo account to run `eas init`, install/configure `expo-updates` using the package manager and verified SDK compatibility, `eas update:configure`, set EAS preview environment values, then build the first preview APK. Avoid EAS Update until a compatible installed build exists.
- The exact Expo project association, signing identity, and first Android build may require user account interaction. Existing Expo Go sessions are not equivalent to standalone installed EAS builds.

## Verified deployment checkpoint — 12 December 2026 (SDW v10)

The existing four Render Free services in Ohio have been adopted by Blueprint `exs-dcedbj6k1f9s739tomig` (`autoSync:false`, no new database). The approved first sync at 08:58Z failed because pinned Node 22.13.1's bundled Corepack rejected pnpm's newer signing key. Replacing the commands with explicit `npx --yes pnpm@10.27.0` fixed all four builds.

- **Admin Web:** Render deploy `dep-dcegqc59el5s73an0250` — **live**.
- **Clinic Web:** Render deploy `dep-dcegqc59el5s73an01pg` — **live**.
- **Patient Web:** Render deploy `dep-dcegqc59el5s73an026g` — **live**.
- **Backend API:** Render deploy `dep-dcegqbt9el5s73an0180` — **update_failed** after its successful build. Its runtime exits because the API service has no `DATABASE_URL` environment variable. It will also require production SMTP fields `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` and `GMAIL_FROM`. `BETTER_AUTH_SECRET` was securely generated by the Blueprint and is already present by key name, as are `SMTP_PORT=587` and `SMTP_SECURE=false`. **Do not regenerate the auth secret.**
- All four builds were tied to code commit `5a50e00757a5eab06863733fff575440796b3a8c`. Confirm newer documentation-only main commits separately.
- **Neon:** Verified existing production branch `br-proud-meadow-bey8pedf`, database `neondb`, 22 migrations, 2 existing accounts, 0 clinics at inspection. No schema writes, production migration or data reset performed.
- **External page verification:** Render reports three services as `live`. Remote web fetch was not possible from the agent network (public host resolution inaccessible); the user must confirm the browser pages render, and API-dependent actions will remain unavailable until the API starts.

### Minimum private setup to unblock the API

1. In https://console.neon.tech, open existing `dentist` → default `production` branch → `neondb` → Connection Details and copy the complete PostgreSQL TLS URL. Ensure `sslmode=require` (or stronger) is present. Do not share it in Git, chat or a client bundle.
2. In https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0 → Environment, add **`DATABASE_URL`** (complete connection URI), **`GMAIL_FROM`**, **`GMAIL_OAUTH_CLIENT_ID`**, **`GMAIL_OAUTH_CLIENT_SECRET`**, **`GMAIL_OAUTH_REFRESH_TOKEN`** from the owner's Google OAuth setup; use `MAIL_TRANSPORT=gmail-api`. Preserve `BETTER_AUTH_SECRET`, the four HTTPS origins, `NODE_ENV=production`, and all PH19 gate values. Save and deploy one new API release.
3. Verify API `/health`, then database-backed `/ready` returns 200 with `status=ready`, and `/v1/public/status` reports `pilotReleaseEnabled=false`. Independently verify synthetic browser sign-in, exact CORS origins, Gmail API account email delivery, protected access denials and persistence before calling deployment complete. Do not use real patient data on the free, unapproved hosting environment.

**Current delivery result: INCOMPLETE / BLOCKED (private API credential configuration).** Do not claim the web+API+Neon integration is complete until API is live and cross-role journeys pass. The PH19 clinical pilot remains **NO-GO**, regardless of any green Render deploy.

