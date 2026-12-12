# DandanLink — Render + Neon + Brevo HTTPS rollout (SDW v10, 12 December 2026)

## Architecture and release boundaries

- API (Render Free, Ohio): https://dandanlink-api-alisina.onrender.com — `srv-dcedahk9v7es73amhjg0`.
- Admin web: https://dandanlink-admin-alisina.onrender.com — `srv-dcedakmgekts73bgangg`.
- Clinic web: https://dandanlink-clinic-alisina.onrender.com — `srv-dcedalugekts73bgar10`.
- Patient web: https://dandanlink-patient-alisina.onrender.com — `srv-dcedan7f3r2c73cbi9d0`.
- Database: **existing** Neon project `dentist` (project ID `little-flower-55373632`), branch `production` (`br-proud-meadow-bey8pedf`), database `neondb`. Last verified migration ledger: 22. No Render Postgres, destructive migration or reset.
- Render Blueprint `exs-dcedbj6k1f9s739tomig` **adopts the four services**, auto-sync disabled, with `render.yaml` as source.
- The three frontends were reported **live** at the earlier deploy IDs Admin `dep-dcegqc59el5s73an0250`, Clinic `dep-dcegqc59el5s73an01pg`, Patient `dep-dcegqc59el5s73an026g`. A healthy frontend does not prove its backend/API actions work.
- Free Render and Neon hosting are for **synthetic development review only**. PH19 clinical pilot remains `NO_GO_PENDING_INDEPENDENT_REVIEW`; every nine required independent approval flags remain false. No real clinical/patient data.

## Release tooling

Render Node 22.13.1's bundled Corepack rejected pnpm's release signing key. Use pinned `npx --yes pnpm@10.27.0` in the Render build/start commands, with the full monorepo installation and per-workspace build/typecheck. The API health check is `/ready`, and web Next.js services bind to `0.0.0.0` on Render's `PORT`.

## Email provider: Brevo Free over HTTPS

The owner selected **Brevo Free** rather than Gmail OAuth. `MAIL_TRANSPORT=brevo-api` uses Brevo **API v3 HTTPS** at `https://api.brevo.com/v3/smtp/email` (port 443). This is an HTTP endpoint despite the path containing `smtp`: it is **not SMTP**. Render Free blocks common outbound SMTP ports; Brevo's HTTPS API avoids this. Brevo's Free plan permits **300 emails/day, not unlimited**. At quota limits, transactional emails may queue/delay; account verification is not guaranteed instantly.

Official instructions: https://developers.brevo.com/docs/send-a-transactional-email ; https://developers.brevo.com/docs/api-key-authentication ; https://developers.brevo.com/docs/getting-started-with-senders-and-domains ; https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan .

### Owner-only setup (never paste credentials into chat or Git)

1. Visit https://app.brevo.com and create or open your **Free** account. Complete any account activation and transactional-email review required by Brevo.
2. Add and **verify an email sender** (and authenticate your own domain where possible) in Brevo's **Senders, Domains & Dedicated IPs** settings. Using a free Gmail address may lead to sender substitution; a verified domain-based sender is recommended for deliverability.
3. Under **SMTP & API → API Keys**, generate a **v3 API key**, not an SMTP key. Use a narrowly scoped key limited to sending transactional email if permissions are available. Copy it into your password manager; never commit it or include it in public `NEXT_PUBLIC_*`/`EXPO_PUBLIC_*` variables.
4. Open the existing Render **API** service at https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0 → **Environment** and set:
   - `DATABASE_URL`: the existing Neon `production/neondb` **pooled** PostgreSQL connection string with `sslmode=require` or stronger; get from https://console.neon.tech. Do not create a new Neon project.
   - `MAIL_TRANSPORT`: `brevo-api` (also declared in the Blueprint).
   - `BREVO_API_KEY`: the **Brevo API v3 key**.
   - `BREVO_SENDER_EMAIL`: the sender email address **verified in Brevo**.
   - Keep the **already generated** `BETTER_AUTH_SECRET`, the exact four public HTTPS origin settings, `DEV_SKIP_EMAIL_VERIFICATION=false`, `NODE_ENV=production` and all PH19 flags false. Do not regenerate the auth secret.
5. **Save, Deploy** the API once (avoid duplicate manual deploys if saving already triggers it). Wait for a successful deploy ID and `/ready` to return a real `{"status":"ready"}` from Neon, then check `/v1/public/status` with `pilotReleaseEnabled=false`.
6. Test an **opt-in synthetic** new account and its verification email to an address you control. Confirm the link works and protected routes deny unauthenticated/foreign users. Verify booking notification consent on synthetic data. Do not send genuine clinical notes, prices, or medical records by email. A 201 response from Brevo means it accepted a message; delivery to an inbox still requires verification.

**No Gmail OAuth credentials, SMTP host/password or Google App Password are required.** SMTP fallback remains for existing local environments that intentionally select `MAIL_TRANSPORT=smtp`. Existing Gmail implementation is removed.

## Completion criteria and pending actions

- Implementation: source, unit tests, production configuration and CI; verify GitHub main SHA and linked full check run.
- Web services: preserve existing live Render frontends, deploy API after secure credentials, verify all relevant web journeys through the same HTTPS API.
- Neon: verify precise branch and migration ledger, schema, API read/write persistence on **synthetic** records only; avoid redundant migrations.
- Email: verify Brevo account activation, API acceptance, email arrival and correct links; no secrets in logs.
- Mobile: server-only email transport change, so **EAS Update not required** and no Android APK rebuild required.
- Current known external blocker: private `DATABASE_URL`, `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` must be entered by owner directly in Render, then the API started and checked. Never claim completion without that evidence.

