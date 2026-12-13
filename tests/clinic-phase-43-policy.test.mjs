import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("PH43 approved six-role platform matrix is wired to authentication, context and tenant scopes",()=>{
 const policy=read("apps/api/src/platform-access.ts"),contract=JSON.parse(read("docs/CLINIC-PHASE-35-ROLE-CONTRACT.json"));
 for(const role of contract.roles){assert.ok(policy.includes(role.id+':['),role.id)}
 assert.ok(policy.includes('platform_admin:["admin-web"]'));assert.ok(policy.includes('receptionist:["clinic-web"]'));
 assert.ok(policy.includes('clinic_owner:["clinic-web","clinic-mobile"]'));assert.ok(policy.includes('patient:["patient-web","patient-mobile"]'));
 assert.ok(policy.includes('!h.has("authorization")&&Boolean(h.get("cookie"))'));
 for(const p of ["apps/api/src/auth.ts","apps/api/src/server.ts","apps/api/src/staff-access.ts","apps/api/src/phase03.ts","apps/api/src/staff-activation.ts"])assert.ok(read(p).includes("platform-access.js"),p);
 assert.ok(read("tests/clinic-phase-40-http-integration.mts").includes("PH43 platform access suite passed"));
});
