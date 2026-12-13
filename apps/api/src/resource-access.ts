import {sqlClient} from "@dandanlink/db";
import {permitsLegacyClinicFixtures} from "./legacy-clinic-fixture-policy.js";
import {fail,type scope} from "./staff-access.js";
export type ResourceContext=Awaited<ReturnType<typeof scope>>;
export async function requireAssignedPatient(ctx:ResourceContext,patientId:string){
 if(permitsLegacyClinicFixtures())return;
 if(!ctx.clinicalAuthorized)fail(403,"CLINICAL_ROLE_REQUIRED");
 const [row]=await sqlClient`SELECT 1 WHERE EXISTS(SELECT 1 FROM clinic_appointments a WHERE a.clinic_id=${ctx.clinic.id} AND a.patient_id=${patientId} AND a.provider_membership_id=${ctx.membership.id} AND a.status NOT IN ('cancelled','no_show')) OR EXISTS(SELECT 1 FROM clinic_encounters e WHERE e.clinic_id=${ctx.clinic.id} AND e.patient_id=${patientId} AND e.provider_membership_id=${ctx.membership.id})`;
 if(!row)fail(403,"PATIENT_CASE_NOT_ASSIGNED");
}
export async function assistantTaskIds(ctx:ResourceContext,tx:any=sqlClient):Promise<string[]>{
 if(ctx.role!=="assistant"||permitsLegacyClinicFixtures())return [];
 const rows=await tx`SELECT t.appointment_id FROM clinic_assistant_tasks t JOIN clinic_appointments a ON a.id=t.appointment_id AND a.clinic_id=t.clinic_id
 JOIN clinic_memberships m ON m.id=t.assistant_membership_id AND m.clinic_id=t.clinic_id
 WHERE t.clinic_id=${ctx.clinic.id} AND t.assistant_membership_id=${ctx.membership.id} AND t.revoked_at IS NULL
 AND m.status='active' AND m.role='assistant' AND a.status IN ('confirmed','arrived','in_treatment')`;
 return rows.map((r:any)=>r.appointment_id as string);
}
export async function requireAssistantTask(ctx:ResourceContext,appointmentId:string|null,tx:any=sqlClient){
 if(ctx.role!=="assistant"||permitsLegacyClinicFixtures())return;
 if(!appointmentId)fail(403,"ASSISTANT_TASK_REQUIRED");
 const [row]=await tx`SELECT 1 FROM clinic_assistant_tasks t JOIN clinic_appointments a ON a.id=t.appointment_id AND a.clinic_id=t.clinic_id
 JOIN clinic_memberships m ON m.id=t.assistant_membership_id AND m.clinic_id=t.clinic_id
 WHERE t.clinic_id=${ctx.clinic.id} AND t.assistant_membership_id=${ctx.membership.id} AND t.appointment_id=${appointmentId} AND t.revoked_at IS NULL AND m.status='active' AND m.role='assistant'
 AND a.status IN ('confirmed','arrived','in_treatment')`;
 if(!row)fail(403,"ASSISTANT_TASK_REQUIRED");
}

export async function requireAssistantPatient(ctx:ResourceContext,patientId:string){
 if(ctx.role!=="assistant"||permitsLegacyClinicFixtures())return;
 const ids=await assistantTaskIds(ctx);
 const [row]=await sqlClient`SELECT 1 FROM clinic_appointments WHERE clinic_id=${ctx.clinic.id} AND patient_id=${patientId} AND id=ANY(${ids}::text[]) LIMIT 1`;
 if(!row)fail(403,"ASSISTANT_TASK_REQUIRED");
}
