import {sqlClient} from "@dandanlink/db";
import {isProvisionedStaff} from "./staff-identity.js";
import {devEmailVerificationDisabled} from "./email-policy.js";
import {permitsLegacyClinicFixtures} from "./legacy-clinic-fixture-policy.js";

export const canonicalRoles=["platform_admin","clinic_owner","dentist","receptionist","dental_assistant","patient"] as const;
export const assignableStaffRoles=["dentist","receptionist","assistant"] as const;
export const isLegacyClinicRole=(role:string)=>role==="manager"||role==="cashier";
export function canonicalClinicRole(role:string){
 switch(role){case"owner":return "clinic_owner";case"dentist":return "dentist";case"receptionist":return "receptionist";case"assistant":return "dental_assistant";default:return null}
}
export function isAssignableStaffRole(role:unknown):boolean{
 return (assignableStaffRoles as readonly unknown[]).includes(role)||permitsLegacyClinicFixtures()&&(role==="manager"||role==="cashier");
}
export function allowsClinicMembership(role:string,status:string,ownerId:string,actorId:string){
 return status==="active"&&(role!=="owner"||ownerId===actorId)&&(canonicalClinicRole(role)!==null||permitsLegacyClinicFixtures()&&isLegacyClinicRole(role));
}
export async function platformGrants(userId:string){
 const [row]=await sqlClient`SELECT EXISTS(SELECT 1 FROM platform_admins WHERE user_id=${userId} AND revoked_at IS NULL) AS admin,
 EXISTS(SELECT 1 FROM platform_support_agents WHERE user_id=${userId} AND revoked_at IS NULL) AS support`;
 return {admin:row.admin===true,support:row.support===true};
}
export async function verifiedClinicalAffiliation(m:{id:string;clinicId:string;userId:string;role:string;status:string;clinicianEnabled:boolean}){
 if(m.status!=="active"||!(m.role==="dentist"||m.role==="owner"&&m.clinicianEnabled||permitsLegacyClinicFixtures()&&m.role==="manager"&&m.clinicianEnabled))return false;
 if(permitsLegacyClinicFixtures())return true;
 const [row]=await sqlClient`SELECT 1 FROM clinic_dentist_drafts d JOIN clinic_dentist_credential_cases c ON c.membership_id=d.membership_id AND c.clinic_id=d.clinic_id WHERE d.membership_id=${m.id} AND d.clinic_id=${m.clinicId} AND d.user_id=${m.userId} AND c.status='verified' AND c.approved_draft_version=d.draft_version AND c.valid_until>=(now() AT TIME ZONE 'Asia/Kabul')::date`;
 return Boolean(row);
}
export async function currentSession(userId:string,sessionId:string){
 const [row]=await sqlClient`SELECT 1 FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id
 WHERE s.id=${sessionId} AND s.user_id=${userId} AND s.expires_at>now() AND (u.email_verified OR ${devEmailVerificationDisabled})`;
 return Boolean(row);
}
export async function patientIdentityAllowed(userId:string){
 if(permitsLegacyClinicFixtures())return true;
 const g=await platformGrants(userId);return !g.admin&&!g.support&&!await isProvisionedStaff(userId);
}

export function canPerformCashierDuties(role:string){return role==="receptionist"&&!permitsLegacyClinicFixtures()||role==="cashier"&&permitsLegacyClinicFixtures()}
