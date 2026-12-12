# DandanLink — Render + Neon + Resend email (SDW v10, December 12, 2026)

## Project resources

- GitHub `Alisina137/dentist`, direct integration to `main`; local Windows folder `D:\projects\dentist`.
- API: https://dandanlink-api-alisina.onrender.com (`srv-dcedahk9v7es73amhjg0`).
- Admin web: https://dandanlink-admin-alisina.onrender.com (`srv-dcedakmgekts73bgangg`).
- Clinic web: https://dandanlink-clinic-alisina.onrender.com (`srv-dcedalugekts73bgar10`).
- Patient web: https://dandanlink-patient-alisina.onrender.com (`srv-dcedan7f3r2c73cbi9d0`).
- Existing Neon PostgreSQL project `dentist` (`little-flower-55373632`), branch `production` (`br-proud-meadow-bey8pedf`), database `neondb`, 22 applied migrations at last verified read. No Render database, schema mutation or reset.
- Render Blueprint `exs-dcedbj6k1f9s739tomig` adopts all four existing **Free** web services, `autoSync:false`. `render.yaml` installs pinned `pnpm@10.27.0` via npx to avoid the Render Node 22 Corepack signature failure. Existing frontend deployments reported live; verify actual browser journeys independently.

## Email delivery — Resend API over HTTPS

The owner selected **Resend Free**, superseding the earlier Brevo and Gmail selections. The server uses `MAIL_TRANSPORT=resend-api`, which posts plain-text messages to `https://api.resend.com/emails` over HTTPS port 443. This does not use blocked SMTP ports on Render Free. The authenticated `RESEND_API_KEY` is server-side only. The sender address `RESEND_FROM_EMAIL` must belong to a domain verified for sending in Resend. Account verification/recovery and opted-in booking-status notifications use this service; the booking outbox supplies per-record idempotency keys to reduce duplicate deliveries on retry. No private clinical records or notes are sent by email. Legacy `smtp` transport remains available for existing local setups.

Resend Free includes **3,000 emails/month with 100/day limit** (check https://resend.com/pricing for changes). For a production-like system sending to arbitrary addresses, verify a domain you own, with the DNS records shown by Resend. The sandbox `onboarding@resend.dev` may allow limited testing to the account owner only and must not be configured as an operational sender for patient registration. A Resend key is **not** an SMTP key or a Gmail OAuth secret.

### Secure setup the owner must perform

1. Open https://resend.com/signup or https://resend.com, register/sign in, and open **Domains** in the dashboard. Add a domain the owner controls and verify its DNS sending records (SPF/DKIM and any additional records Resend specifies). A Gmail address alone cannot be used as a sending domain.
2. Open **API Keys** and create a key for DandanLink, granting only send-email permissions where possible. Store it privately; **never paste it into chat, Git, logs or `NEXT_PUBLIC_*`/`EXPO_PUBLIC_*`**.
3. In https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0 → **Environment**, set:
   - `DATABASE_URL`: existing **pooled** Neon `production/neondb` connection URL with `sslmode=require` or stronger. Get it securely from https://console.neon.tech.
   - `MAIL_TRANSPORT`: `resend-api` (declared in the Render Blueprint).
   - `RESEND_API_KEY`: the private Resend email-sending API key.
   - `RESEND_FROM_EMAIL`: e.g. `noreply@your-verified-domain.tld` (not an invented address). All sender DNS verification must succeed.
   - Preserve existing generated `BETTER_AUTH_SECRET`, exact HTTPS origins, `NODE_ENV=production`, `DEV_SKIP_EMAIL_VERIFICATION=false`, `ALLOW_ADMIN_BOOTSTRAP=false` and all nine `PH19_*_APPROVED=false`.
4. Save the variables and let Render trigger exactly one API deployment. Confirm a successful terminal deployment on the intended main revision and `/ready` returns 200 with `status=ready` against the intended Neon database; then confirm `/v1/public/status` reports `pilotReleaseEnabled=false`.
5. Verify a synthetic account email to a mailbox you own, verify the link, test a synthetic opted-in booking email and forbidden cross-role access. A 200 provider response means accepted, **not necessarily delivered to inbox**; check Resend Logs and actual mailbox. Never test with real patient medical information.

Until `DATABASE_URL`, `RESEND_API_KEY` and a verified `RESEND_FROM_EMAIL` are in Render, API startup or transactional delivery cannot be certified. No migration is required for this transport change; do not re-run applied migrations. This server-only change needs **no EAS Update or Android APK build**.

**Clinical safety:** Existing free Render and Neon services are for **synthetic review only**. The PH19 health-data pilot remains **NO-GO_PENDING_INDEPENDENT_REVIEW** until nine independently validated legal/clinical/security controls and hosting requirements are met.

Sources: https://resend.com/features/email-api ; https://resend.com/pricing ; https://resend.com/changelog/new-domains-workflow .
