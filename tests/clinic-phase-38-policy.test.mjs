import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("PH38 administrator review uses MFA and current web session for every action",()=>{
 const api=read("apps/api/src/admin-owner-application-router.ts");
 for(const s of ["requireCurrentAdmin","u.email_verified","u.two_factor_enabled","f.verified","s.expires_at>now()","FOR SHARE OF a,u,f,s","ADMIN_WEB_SESSION_REQUIRED","SELF_REVIEW_DENIED","STALE_REVISION","EVIDENCE_INTEGRITY_FAILED","EVIDENCE_CHECK_REQUIRED","approved_pending_plan","clinic_owner_application_reviews","owner_application.evidence_downloaded","application/octet-stream"])assert.ok(api.includes(s),s);
 assert.doesNotMatch(api,/INSERT INTO (clinics|clinic_memberships|clinic_subscriptions|platform_subscription_invoices|clinic_owner_activations)\b/i);
});
test("PH38 review queue, translations, document attachments and alerts are integrated in the admin-only workspace",()=>{
 const shell=read("apps/admin-web/app/admin/admin-shell.tsx"),page=read("apps/admin-web/app/admin/ownership/page.tsx"),center=read("apps/api/src/admin-center-router.ts");
 assert.ok(shell.includes('href:"/admin/ownership"'));
 assert.ok(shell.includes('NAV.filter(item=>item.key==="support"||item.key==="analytics")'));
 assert.ok(page.includes('credentials:"include"'));assert.ok(page.includes("URL.revokeObjectURL"));
 for(const lang of ["en","fa-AF","ps-AF"])assert.ok(page.includes(lang==="en"?"en:{":'"'+lang+'":{'));
 assert.ok(center.includes('add("ownership"'));assert.ok(center.includes('"/admin/ownership"'));
 assert.ok(read(".github/workflows/ci.yml").includes("clinic-phase-38-http-integration.mts"));
});
