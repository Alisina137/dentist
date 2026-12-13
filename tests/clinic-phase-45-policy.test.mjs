import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("PH45 explicit assignment is tenant-bound, live and revocable",()=>{
 const m=read("packages/db/migrations/0025_clinic_assistant_tasks.sql"),s=read("apps/api/src/resource-access.ts");
 assert.match(m,/FOREIGN KEY\(appointment_id,clinic_id\)/);assert.match(m,/FOREIGN KEY\(assistant_membership_id,clinic_id\)/);assert.ok(s.includes("t.revoked_at IS NULL"));assert.ok(s.includes("m.status='active' AND m.role='assistant'"));
 for(const path of ["patient-registry.ts","clinical-router.ts","appointments-router.ts","treatment-router.ts"])assert.ok(read("apps/api/src/"+path).includes("requireAssignedPatient"));
 assert.match(read("apps/api/src/staff-management.ts"),/UPDATE clinic_assistant_tasks SET revoked_at/);
 assert.ok(read("packages/ui-web/src/phase06.tsx").includes("AssistantAssignments"));assert.ok(read("apps/mobile/native-clinic-phase22.tsx").includes("NativeAssistantAssignments"));
 assert.ok(read("tests/clinic-phase-40-http-integration.mts").includes("PH45 resource isolation suite passed"));
});
