import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Phase37 patient and clinic workspace expose new applicant form",()=>{
 const app=read("apps/mobile/App.tsx"),clinic=read("apps/mobile/native-clinic.tsx");
 assert.doesNotMatch(app,/type AccountSection=.*"ownership"/);
 assert.ok(!app.includes('accountSection==="ownership"'));
 assert.ok(clinic.includes('<NativeOwnerApplication locale={locale} request={phase20Request}'));
 assert.ok(read("apps/patient-web/app/account/clinic-ownership/page.tsx").includes("OwnerApplicationPortal"));
});
test("Phase37 legacy creation is guarded and applicants cannot create memberships",()=>{
 const legacy=read("apps/api/src/phase02.ts"),policy=read("apps/api/src/legacy-clinic-fixture-policy.ts"),api=read("apps/api/src/owner-application-router.ts");
 assert.ok(legacy.includes('if(!permitsLegacyClinicFixtures())fail(409,"OWNERSHIP_APPLICATION_REQUIRED")'));
 assert.ok(policy.includes('env.NODE_ENV!=="test"'));
 assert.ok(policy.includes('u.pathname==="/dandan_test"'));
 assert.doesNotMatch(api,/INSERT INTO (clinic_memberships|clinic_subscriptions|platform_subscription_invoices|clinics)\b/i);
});
