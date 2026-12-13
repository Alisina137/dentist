import {sqlClient} from "@dandanlink/db";
import {permitsLegacyClinicFixtures} from "./legacy-clinic-fixture-policy.js";
export type Surface="admin-web"|"clinic-web"|"patient-web"|"clinic-mobile"|"patient-mobile"|"legacy-mobile"|"invalid";
export type Workspace="admin"|"clinic"|"patient"|"shared";
export const roleSurfaces={
 platform_admin:["admin-web"],clinic_owner:["clinic-web","clinic-mobile"],dentist:["clinic-web","clinic-mobile"],
 receptionist:["clinic-web"],dental_assistant:["clinic-web","clinic-mobile"],patient:["patient-web","patient-mobile"]
} as const;
export function surface(h:Headers):Surface{
 const origin=h.get("origin"),native=h.get("x-dandanlink-client");
 if(native){
  if(origin||!["clinic-mobile","patient-mobile"].includes(native))return "invalid";
  return native as Surface;
 }
 if(origin){
  if(origin===(process.env.ADMIN_WEB_URL||"http://localhost:3000"))return "admin-web";
  if(origin===(process.env.CLINIC_WEB_URL||"http://localhost:3001"))return "clinic-web";
  if(origin===(process.env.PATIENT_WEB_URL||"http://localhost:3002"))return "patient-web";
  return "invalid";
 }
 // Backward compatibility for already installed owner/dentist/assistant/patient review clients.
 // This never confers a web-only grant.
 return "legacy-mobile";
}
export const isBrowserCookie=(h:Headers,s:Surface)=>surface(h)===s&&!h.has("authorization")&&Boolean(h.get("cookie"));
export function workspaceAllowed(workspace:Workspace,h:Headers){
 if(permitsLegacyClinicFixtures())return true;
 const s=surface(h);
 if(s==="invalid")return false;
 if(workspace==="admin")return isBrowserCookie(h,"admin-web");
 if(workspace==="clinic")return s==="clinic-web"||s==="clinic-mobile"||s==="legacy-mobile";
 if(workspace==="patient")return s==="patient-web"||s==="patient-mobile"||s==="legacy-mobile";
 return true;
}
export function clinicRoleAllowed(role:string,h:Headers){
 if(permitsLegacyClinicFixtures())return true;
 if(!workspaceAllowed("clinic",h))return false;
 if(role==="receptionist")return isBrowserCookie(h,"clinic-web");
 const canonical=role==="owner"?"clinic_owner":role==="assistant"?"dental_assistant":role;
 const s=surface(h)==="legacy-mobile"?"clinic-mobile":surface(h);
 const permitted=roleSurfaces[canonical as keyof typeof roleSurfaces] as readonly string[]|undefined;
 return ["owner","dentist","assistant"].includes(role)&&Boolean(permitted?.includes(s));
}
export function routeWorkspace(path:string):Workspace|null{
 const p=path.toLowerCase().replace(/^\/v1(?=\/|$)/,"");
 if(/^\/(admin|insights\/platform|support\/admin|listings\/admin|reviews\/admin|portability\/admin)(\/|$)/.test(p))return "admin";
 if(/^\/(team|clinics|clinic|owner-applications|staff-activation|registry|expenses|operations|appointments|clinical|chart|treatments|billing|listings\/clinics|booking\/clinics|insights\/clinics|portability\/clinics|pilot-feedback\/clinics)(\/|$)/.test(p))return "clinic";
 if(/^\/(patients|booking|patient-favorites|reviews\/my)(\/|$)/.test(p))return "patient";
 if(/^\/(me|support|reviews\/reports)(\/|$)/.test(p))return "shared";
 return null;
}
export async function identityPolicy(userId:string){
 const [r]=await sqlClient`SELECT
  EXISTS(SELECT 1 FROM platform_admins WHERE user_id=${userId} AND revoked_at IS NULL) AS admin,
  EXISTS(SELECT 1 FROM platform_support_agents WHERE user_id=${userId} AND revoked_at IS NULL) AS retired_support,
  EXISTS(SELECT 1 FROM clinic_staff_credentials WHERE user_id=${userId}) AS managed_staff,
  EXISTS(SELECT 1 FROM patient_profiles WHERE user_id=${userId}) AS patient,
  ARRAY(SELECT DISTINCT m.role FROM clinic_memberships m JOIN clinics c ON c.id=m.clinic_id
    WHERE m.user_id=${userId} AND m.status='active' AND c.status='approved'
    AND m.role IN ('owner','dentist','receptionist','assistant') AND (m.role<>'owner' OR c.owner_user_id=m.user_id)) AS roles`;
 return {admin:r.admin===true,retiredSupport:r.retired_support===true,managedStaff:r.managed_staff===true,patient:r.patient===true,roles:r.roles as string[]};
}
export async function loginSurfaceAllowed(email:string,h:Headers){
 if(permitsLegacyClinicFixtures())return true;
 const s=surface(h);if(s==="invalid")return false;
 const [u]=await sqlClient`SELECT id FROM auth_users WHERE lower(email)=${email} LIMIT 1`;
 if(!u)return s!=="admin-web"; // the password provider still rejects unknown identities
 const p=await identityPolicy(u.id);
 if(p.admin)return s==="admin-web"&&!h.has("authorization");
 if(p.retiredSupport)return false;
 if(s==="admin-web")return false;
 if(p.managedStaff){
  if(s==="clinic-web")return !h.has("authorization")&&p.roles.length>0;
  return (s==="clinic-mobile"||s==="legacy-mobile")&&p.roles.some(r=>["owner","dentist","assistant"].includes(r));
 }
 if(s==="clinic-mobile"&&p.roles.length>0&&p.roles.every(r=>r==="receptionist"))return false;
 if(s==="legacy-mobile"&&p.roles.length>0&&p.roles.every(r=>r==="receptionist")&&!p.patient)return false;
 return true;
}
export async function identityRequestAllowed(userId:string,h:Headers,workspace:Workspace){
 if(permitsLegacyClinicFixtures())return true;
 const p=await identityPolicy(userId),s=surface(h);
 if(s==="invalid")return false;
 if(p.admin)return isBrowserCookie(h,"admin-web")||(workspace==="shared"&&s==="clinic-web"&&!h.has("authorization")&&process.env.NODE_ENV==="development"&&process.env.DEV_SKIP_EMAIL_VERIFICATION==="true");
 if(p.retiredSupport)return false;
 if(s==="admin-web")return false;
 if(p.managedStaff){
  if(workspace==="patient"||s==="patient-web"||s==="patient-mobile")return false;
  return p.roles.some(r=>clinicRoleAllowed(r,h));
 }
 if(workspace==="clinic"&&p.roles.length>0&&!p.roles.some(r=>clinicRoleAllowed(r,h)))return false;
 if(workspace==="shared"&&(s==="clinic-mobile"||s==="legacy-mobile")&&p.roles.length>0&&p.roles.every(r=>r==="receptionist")&&!p.patient)return false;
 return true;
}
