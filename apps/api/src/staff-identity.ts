import {sqlClient} from "@dandanlink/db";
// Reserved non-deliverable identity namespace. No actual email ownership is asserted.
export const staffDomain="@staff.dandanlink.invalid";
export function isStaffAlias(input:unknown):boolean{
 return typeof input==="string"&&input.trim().toLowerCase().endsWith(staffDomain);
}
export function permanentUsername(input:unknown):string|null{
 if(typeof input!=="string")return null;
 const s=input.trim().toLowerCase();
 return /^[a-z][a-z0-9._-]{3,39}$/.test(s)&&!s.startsWith("staff-")&&!s.startsWith("provisioned-")?s:null;
}
export async function staffLoginAllowed(email:string){
 const [row]=await sqlClient`SELECT 1 FROM auth_users u JOIN clinic_staff_credentials x ON x.user_id=u.id AND x.state='consumed'
 JOIN clinic_memberships m ON m.id=x.membership_id AND m.user_id=u.id AND m.clinic_id=x.clinic_id
 JOIN clinics c ON c.id=m.clinic_id WHERE lower(u.email)=${email.toLowerCase()} AND m.status='active' AND m.role IN ('dentist','receptionist','assistant') AND c.status='approved' LIMIT 1`;
 return Boolean(row);
}
export async function isProvisionedStaff(userId:string){
 const [row]=await sqlClient`SELECT 1 FROM clinic_staff_credentials WHERE user_id=${userId} LIMIT 1`;return Boolean(row);
}
