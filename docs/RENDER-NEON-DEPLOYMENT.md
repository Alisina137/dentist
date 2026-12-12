# DandanLink — Render + Neon + Gmail API HTTPS (SDW v10, 12 December 2026)

## Infrastructure

- Repository: https://github.com/Alisina137/dentist (`main`); local folder `D:\projects\dentist`.
- API: https://dandanlink-api-alisina.onrender.com, existing Render Free service `srv-dcedahk9v7es73amhjg0`.
- Admin: https://dandanlink-admin-alisina.onrender.com, existing Render service `srv-dcedakmgekts73bgangg`.
- Clinic: https://dandanlink-clinic-alisina.onrender.com, existing Render service `srv-dcedalugekts73bgar10`.
- Patient web: https://dandanlink-patient-alisina.onrender.com, existing Render service `srv-dcedan7f3r2c73cbi9d0`.
- **Existing** Neon project `dentist` (`little-flower-55373632`), production branch `br-proud-meadow-bey8pedf`, `neondb`, 22 recorded migrations at last read. No migrations, destructive resets, or new resources for this mail-only switch.
- Render Blueprint `exs-dcedbj6k1f9s739tomig` adopts these existing services, `autoSync:false`. Node 22.13.1 uses `npx --yes pnpm@10.27.0` (Render's bundled Corepack signatures failed). API health check is `/ready`.
- Existing Admin, Clinic and Patient frontend Render services were live when checked earlier. Their API interactions remain unverified while API startup is blocked by missing private environment configuration.

## Gmail API HTTPS instead of SMTP or third-party domain

The user does not own a custom domain, and decided to use **Gmail API** instead of previously trialed Brevo, Resend and Mailjet. There is **no custom sending domain requirement**: use a real Gmail mailbox owned by the user that gives OAuth consent. Gmail sending limits and abuse policies still apply; this is not an unlimited bulk-mail platform.

The backend uses `MAIL_TRANSPORT=gmail-api`. `apps/api/src/gmail-api.ts` refreshes Google OAuth2 credentials through `https://oauth2.googleapis.com/token`, builds RFC-compatible MIME in memory with Nodemailer streamTransport (no SMTP socket), then posts base64url MIME to `https://gmail.googleapis.com/gmail/v1/users/me/messages/send`. Sender `GMAIL_FROM` must correspond to the authorized Gmail account or configured send-as alias. Only OAuth scope **`https://www.googleapis.com/auth/gmail.send`** is needed: don't request Gmail read/delete/full mailbox scopes.

Account verification and password-recovery links plus opted-in booking-status notifications use the same transport. Current DandanLink auth sends **verification links**, not numeric OTP codes. No clinical notes or medical records should appear in email. SMTP remains as explicit local/legacy fallback. No mobile changes, APK or EAS Update required.

### One-time owner-only Google setup

1. At https://console.cloud.google.com create or select a Google Cloud project for sending from **your own Gmail account**. Enable the **Gmail API**.
2. Under Google Auth Platform configure app name/contact, the audience/consent screen, and the send-only scope `https://www.googleapis.com/auth/gmail.send`. If your account offers the **Personal** audience and this project qualifies, choose it; Google documents that it is limited to your own creating Google account and not subject to external Testing refresh-token expiry. If Personal is unavailable, follow Google's current OAuth verification/consent policy for your use; **External → Testing refresh tokens for gmail.send generally expire after 7 days**, so don't treat that setup as stable production email delivery.
3. Create an OAuth 2.0 **Web application** client. If using Google's OAuth 2.0 Playground, register exactly the redirect URI `https://developers.google.com/oauthplayground` on your own client.
4. Open https://developers.google.com/oauthplayground and its settings. Select **Use your own OAuth credentials**, enter client ID and secret privately, authorize only `https://www.googleapis.com/auth/gmail.send` while logged into the intended Gmail sender, request offline access, and exchange the authorization code for a refresh token. Safeguard the refresh token and client secret. Never paste them in chat, Git, screenshots or logs. Google may require testing/verification steps based on the current app configuration and region.
5. On https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0 → Environment, set:
   - `DATABASE_URL`: existing Neon `production/neondb` **pooled** PostgreSQL URL with `sslmode=require` or stronger, from https://console.neon.tech.
   - `MAIL_TRANSPORT=gmail-api` (set in `render.yaml`).
   - `GMAIL_FROM`: the **authorized Gmail account** or valid configured send-as alias.
   - `GMAIL_OAUTH_CLIENT_ID`: client ID.
   - `GMAIL_OAUTH_CLIENT_SECRET`: client secret.
   - `GMAIL_OAUTH_REFRESH_TOKEN`: refresh token from owner authorization with the **gmail.send** scope.
   - Preserve the existing generated `BETTER_AUTH_SECRET`, `NODE_ENV=production`, four HTTPS public origin values, `ALLOW_ADMIN_BOOTSTRAP=false`, `DEV_SKIP_EMAIL_VERIFICATION=false`, and all nine PH19 approval flags false. No SMTP, Mailjet, Brevo or Resend keys are needed.
6. Save environment and deploy once. Verify API `/health` and `/ready` return successful responses; `/v1/public/status` should show `pilotReleaseEnabled=false`.
7. Perform a controlled **synthetic** account registration and verification-link email to an inbox you own, plus password recovery and consent-based booking notifications, protected access checks, exact frontend API URLs and persistence. Inspect the actual mailbox; HTTP success is not proof of delivery. No real clinical patient information on Free Render/Neon.

Official documentation:
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send
- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://developers.google.com/identity/protocols/oauth2
- https://support.google.com/cloud/answer/15549945
- https://render.com/docs/free

## Current blockers and release gate

Until the user securely configures `DATABASE_URL` and all four `GMAIL_*` OAuth environment values in Render, the backend cannot be declared live. A GitHub CI pass and healthy frontend do not establish successful email delivery or auth. The PH19 clinical pilot remains **NO-GO pending independent legal, security and clinical reviews**, regardless of code or API health. Preserve all existing Neon data and generated auth secret.
