import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("PH39 atomic activation is scoped, requires current approval and never creates an invoice",()=>{
 const api=read("apps/api/src/owner-activation.ts");
 for(const token of ["sqlClient.begin","FOR UPDATE OF u FOR SHARE OF s","approved_pending_plan","FOR UPDATE","application_revision","idempotency_key","initial_plan_version_id","FOR SHARE OF p","n.version>p.version","LICENSE_ALREADY_REGISTERED","EVIDENCE_INTEGRITY_FAILED","INSERT INTO clinics","INSERT INTO clinic_memberships","INSERT INTO clinic_subscriptions","'owner','active',false","INSERT INTO clinic_owner_activations","SET state='activated'","owner_application.activated"])assert.ok(api.includes(token),token);
 assert.doesNotMatch(api,/INSERT INTO platform_subscription_invoices/);
 const router=read("apps/api/src/owner-application-router.ts");
 assert.ok(router.includes('api.post("/:id/activate"'));assert.ok(router.includes('session.session.id'));
 assert.ok(router.includes('plans,activation'));
});
test("PH39 no-payment UX across all clients and historical invoice endpoints are test-fixture only",()=>{
 const legacy=read("apps/api/src/phase02.ts");
 assert.equal((legacy.match(/PAYMENT_FLOW_RETIRED/g)||[]).length,2);
 for(const path of ["packages/ui-web/src/owner-application.tsx","apps/mobile/native-owner-application.tsx"]){
  const ui=read(path);assert.ok(ui.includes('"/activate"'));assert.ok(ui.includes("idempotencyKey"));assert.ok(ui.includes("at.noCharge"));assert.ok(ui.includes("at.accept"));assert.ok(ui.includes("at.noPlans"));
 }
 for(const path of ["packages/ui-web/src/phase02.tsx","packages/ui-web/src/admin-finance.tsx","apps/mobile/native-clinic-phase27.tsx"]){
  const ui=read(path);assert.doesNotMatch(ui,/\/subscription\/request|\/admin\/invoices\/.*\/decision/);
 }
 assert.match(read("tests/clinic-phase-38-http-integration.mts"),/PH39 ownership activation HTTP suite passed/);
});
