# DandanLink — Render + Neon + Mailjet HTTPS (SDW v10, December 12, 2026)

## Deployment topology and safety

- GitHub `Alisina137/dentist` main; Windows local `D:\projects\dentist`.
- Existing Render Free services (Ohio): API https://dandanlink-api-alisina.onrender.com (`srv-dcedahk9v7es73amhjg0`), Admin https://dandanlink-admin-alisina.onrender.com (`srv-dcedakmgekts73bgangg`), Clinic https://dandanlink-clinic-alisina.onrender.com (`srv-dcedalugekts73bgar10`), Patient https://dandanlink-patient-alisina.onrender.com (`srv-dcedan7f3r2c73cbi9d0`).
- Existing Neon project `dentist` (`little-flower-55373632`), branch `production` (`br-proud-meadow-bey8pedf`), database `neondb` (22 applied migrations as of last check). **No database mutation, reset, new DB or migrations** for this hosting/email change.
- Blueprint `exs-dcedbj6k1f9s739tomig` adopts existing four services, no auto-sync. Render Node 22.13.1 uses pinned `npx --yes pnpm@10.27.0` (bundled Corepack signature verification fails). API health is `/ready`.
- Admin/Clinic/Patient previously deployed live, while API startup failed due to absent `DATABASE_URL`. Do not interpret 3 live frontends as working backend login.

## Mailjet — transactional verification emails without owning a domain

The user selected **Mailjet Free**, superseding earlier Gmail, Brevo and Resend choices, because they do not own a domain and need to send verification emails to actual users. Mailjet permits validating an **individual sender address**, including a Gmail account, by clicking a confirmation link, subject to account approval and deliverability limitations. Gmail/other free-mail senders are explicitly discouraged by Mailjet: higher spam rates or nondelivery due to missing domain authentication / DMARC alignment. Do **not** promise delivery until an actual email reaches a controlled inbox.

Free Mailjet currently allows **up to 6,000 emails/month and 200/day**. The backend uses Mailjet's **Send API v3.1** over HTTPS `POST https://api.mailjet.com/v3.1/send` and Basic Auth (public API key as username; private secret as password). It uses plain text, one recipient per message, verifies message-level `Status=success`, never logs credentials or email contents. Account verification/recovery emails and consent-based booking notifications share this transport. The booking notification `CustomID` helps tracing but **does not guarantee deduplication** if a network timeout occurs after acceptance. Legacy explicit SMTP remains for local/dev use.

Official docs:
- Sender verification: https://documentation.mailjet.com/hc/en-us/articles/360042759253-How-to-add-a-sender-address
- API send schema: https://dev.mailjet.com/docs/email-api/send-api-v31/send-basic-email
- Authentication: https://dev.mailjet.com/docs/email-api/email-api-overview/authentication
- Free plan: https://www.mailjet.com/pricing/

### Owner-only setup

1. Register/sign into https://app.mailjet.com and complete account activation. In **Account Settings → Senders & Domains → Add a Sender Address**, enter the Gmail address you own, and click the verification link received in that Gmail inbox. Confirm the sender shows **Active**. You do not need to buy a domain to activate an individual sender, though this does not guarantee delivery; a domain with SPF/DKIM is strongly preferred later.
2. In Mailjet **Account Settings → API Keys**, copy your **Public API Key** and **Private API Secret Key**. These are a matched pair used together for HTTPS Basic Auth; do **not** create or paste SMTP credentials. Account approval might limit sending; verify that API sending is allowed on your account.
3. Open the existing Render API https://dashboard.render.com/web/srv-dcedahk9v7es73amhjg0 → **Environment** and set:
   - `DATABASE_URL`: pooled Neon connection from existing `dentist / production / neondb`, with `sslmode=require` or stronger.
   - `MAIL_TRANSPORT=mailjet-api` (controlled by `render.yaml` Blueprint).
   - `MAILJET_API_KEY`: Mailjet **public** API key; still keep server-side.
   - `MAILJET_SECRET_KEY`: corresponding **private** API secret; NEVER paste into chat/Git or frontend variables.
   - `MAILJET_SENDER_EMAIL`: exact **Active** sender address verified in Mailjet (your Gmail if accepted).
   - Preserve the existing generated `BETTER_AUTH_SECRET`, `NODE_ENV=production`, `DEV_SKIP_EMAIL_VERIFICATION=false`, `ALLOW_ADMIN_BOOTSTRAP=false`, public origin URLs and all PH19 pilot approval flags false.
4. Save/Deploy once (do not duplicate deploys), verify terminal Render API deploy, then check `GET /health`, DB-backed `GET /ready` (200 with ready), `GET /v1/public/status` with `pilotReleaseEnabled=false`.
5. Use **synthetic test accounts** and inboxes you control to test verification links and password recovery, plus opted-in booking notification and wrong-tenant denial. Check Mailjet delivery statistics AND inbox to verify receipt; API acceptance is not inbox delivery. No real healthcare patient data.

**Current external blockers:** The user alone must activate Mailjet sender and set server credentials, plus securely set the existing Neon connection in Render. Source builds can pass without proving live sending. No EAS Update/APK is required for a backend-only mail transport switch. Free Render and Neon are **not authorized for actual clinical data**; PH19 release remains `NO_GO_PENDING_INDEPENDENT_REVIEW` pending independent legal, security and healthcare reviews.
