import {createHash,randomUUID} from "node:crypto";
import {sqlClient} from "@dandanlink/db";

export class ActivationFault extends Error{constructor(public status:number,public code:string){super(code)}}
function fail(status:number,code:string):never{throw new ActivationFault(status,code)}
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
type Actor={id:string;sessionId:string};
export async function availableOwnerPlans(){
 return sqlClient`SELECT DISTINCT ON (plan_key,billing_period) id,label,billing_period AS "billingPeriod",staff_limit AS "staffLimit",
 branch_limit AS "branchLimit",entitlements,grace_days AS "graceDays",version
 FROM platform_plan_versions WHERE active AND effective_at<=now()
 ORDER BY plan_key,billing_period,version DESC,id`;
}
export async function ownerActivationView(application:string,actor:string,tx:any=sqlClient){
 const [a]=await tx`SELECT x.clinic_id AS "clinicId",x.subscription_id AS "subscriptionId",x.initial_plan_version_id AS "planVersionId",
 x.activated_at AS "activatedAt",p.label AS "planLabel",p.billing_period AS "billingPeriod",s.status AS "subscriptionStatus",s.current_period_ends_at AS "periodEndsAt",
 c.display_name AS "clinicName" FROM clinic_owner_activations x
 JOIN clinics c ON c.id=x.clinic_id AND c.owner_user_id=x.applicant_user_id
 JOIN clinic_subscriptions s ON s.id=x.subscription_id AND s.clinic_id=x.clinic_id
 JOIN platform_plan_versions p ON p.id=x.initial_plan_version_id
 WHERE x.application_id=${application} AND x.applicant_user_id=${actor}`;
 return a||null;
}
function payload(raw:unknown,application:string){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))fail(422,"INVALID_BODY");
 const b=raw as Record<string,unknown>;
 if(Object.keys(b).some(k=>!["revision","planVersionId","idempotencyKey","accepted"].includes(k)))fail(422,"UNEXPECTED_FIELD");
 if(typeof b.revision!=="number"||!Number.isSafeInteger(b.revision)||b.revision<1||b.revision>=2147483647)fail(422,"INVALID_REVISION");
 if(!uuid(b.planVersionId))fail(422,"INVALID_PLAN");
 if(b.idempotencyKey!==application+":"+b.planVersionId)fail(422,"INVALID_ACTIVATION_KEY");
 if(b.accepted!==true)fail(422,"PLAN_ACCEPTANCE_REQUIRED");
 return {revision:b.revision,plan:b.planVersionId,key:String(b.idempotencyKey)};
}
export async function activateOwner(application:string,actor:Actor,raw:unknown,validate:(value:unknown,complete:boolean)=>Record<string,string>){
 const b=payload(raw,application);
 return sqlClient.begin(async tx=>{
  // Lock the user and application; validate the same real session and current eligibility.
  const [u]=await tx`SELECT u.id,u.email_verified FROM auth_users u JOIN auth_sessions s ON s.user_id=u.id
   WHERE u.id=${actor.id} AND s.id=${actor.sessionId} AND s.expires_at>now() FOR UPDATE OF u FOR SHARE OF s`;
  if(!u||!u.email_verified)fail(403,"EMAIL_VERIFICATION_REQUIRED");
  const [privilege]=await tx`SELECT (EXISTS(SELECT 1 FROM platform_admins WHERE user_id=${actor.id} AND revoked_at IS NULL)
   OR EXISTS(SELECT 1 FROM platform_support_agents WHERE user_id=${actor.id} AND revoked_at IS NULL)) AS denied`;
  if(privilege.denied)fail(403,"WORKSPACE_DENIED");
  const [row]=await tx`SELECT * FROM clinic_owner_applications WHERE id=${application} AND applicant_user_id=${actor.id} FOR UPDATE`;
  if(!row)fail(404,"NOT_FOUND");
  if(row.state==="activated"){
   const [existing]=await tx`SELECT idempotency_key,initial_plan_version_id FROM clinic_owner_activations WHERE application_id=${application} AND applicant_user_id=${actor.id}`;
   if(!existing||existing.idempotency_key!==b.key||existing.initial_plan_version_id!==b.plan)fail(409,"ALREADY_ACTIVATED");
   const result=await ownerActivationView(application,actor.id,tx);
   if(!result)fail(409,"ACTIVATION_UNAVAILABLE");
   return {activation:result,replayed:true};
  }
  if(row.state!=="approved_pending_plan")fail(409,"APPROVAL_REQUIRED");
  if(row.revision!==b.revision)fail(409,"STALE_REVISION");
  const [review]=await tx`SELECT reviewer_user_id,reason,created_at FROM clinic_owner_application_reviews
   WHERE application_id=${application} AND application_revision=${row.revision-1} AND decision='approve' AND reviewer_user_id<>${actor.id}`;
  if(!review)fail(409,"APPROVAL_REQUIRED");
  const [p]=await tx`SELECT p.* FROM platform_plan_versions p WHERE p.id=${b.plan} AND p.active AND p.effective_at<=now()
   AND NOT EXISTS(SELECT 1 FROM platform_plan_versions n WHERE n.plan_key=p.plan_key AND n.billing_period=p.billing_period
   AND n.active AND n.effective_at<=now() AND n.version>p.version) FOR SHARE OF p`;
  if(!p||!["monthly","annual"].includes(p.billing_period)||p.staff_limit<1||p.branch_limit<1)fail(422,"PLAN_UNAVAILABLE");
  const d=validate(row.clinic_details,true);
  // Location intake is international; clinical operations, currency, timezone and licensing are still Afghanistan-scoped.
  if(d.country!=="AF")fail(409,"COUNTRY_ACTIVATION_NOT_AVAILABLE");
  // Prevent two new applications from activating the same normalized clinic license.
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(lower(trim(${d.licenseNumber})),3900))`;
  const [duplicate]=await tx`SELECT id FROM clinics WHERE lower(trim(license_number))=lower(trim(${d.licenseNumber})) LIMIT 1`;
  if(duplicate)fail(409,"LICENSE_ALREADY_REGISTERED");
  const docs=await tx`SELECT e.id,e.kind,e.file_name,e.mime,e.size_bytes,e.digest,p.content_base64,e.created_at
   FROM clinic_owner_application_evidence e JOIN clinic_owner_evidence_payloads p ON p.evidence_id=e.id
   WHERE e.application_id=${application} AND e.applicant_user_id=${actor.id} ORDER BY e.created_at,e.id`;
  if(!docs.some(x=>x.kind==="clinic_license")||docs.length>5)fail(409,"LICENSE_REQUIRED");
  for(const doc of docs){
   if(typeof doc.content_base64!=="string"||doc.content_base64.length>2796204)fail(409,"EVIDENCE_INTEGRITY_FAILED");
   const bytes=Buffer.from(doc.content_base64,"base64");
   const mime=bytes.subarray(0,5).toString()==="%PDF-"?"application/pdf":bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?"image/png":bytes[0]===255&&bytes[1]===216&&bytes[2]===255?"image/jpeg":null;
   if(bytes.length!==doc.size_bytes||bytes.length<8||bytes.length>2097152||mime!==doc.mime||
    bytes.toString("base64")!==doc.content_base64||createHash("sha256").update(bytes).digest("hex")!==doc.digest)fail(409,"EVIDENCE_INTEGRITY_FAILED");
  }
  const clinic=randomUUID(),member=randomUUID(),subscription=randomUUID();
  const days=p.billing_period==="annual"?365:30;
  await tx`INSERT INTO clinics(id,owner_user_id,legal_name,display_name,clinic_type,province,city,district,address,phone,email,license_number,
   planned_dentist_count,timezone,status,selected_plan_id,submitted_at,reviewed_at)
   VALUES(${clinic},${actor.id},${d.legalName},${d.displayName},${d.clinicType},${d.province},${d.city},${d.district||null},${d.address},
   ${d.phone.replace(/[\s()-]/g,"")},${d.email.toLowerCase()},${d.licenseNumber},${Number(d.plannedDentistCount)},'Asia/Kabul','approved',${p.id},${row.submitted_at},${review.created_at})`;
  await tx`INSERT INTO clinic_memberships(id,clinic_id,user_id,role,status,clinician_enabled)
   VALUES(${member},${clinic},${actor.id},'owner','active',false)`;
  await tx`INSERT INTO clinic_subscriptions(id,clinic_id,plan_version_id,status,current_period_ends_at)
   VALUES(${subscription},${clinic},${p.id},'active',now()+${days}::int*interval '1 day')`;
  // Compatibility with existing clinic verification views: copy bounded verified documents into private clinic scope.
  for(const doc of docs)await tx`INSERT INTO clinic_evidence(id,clinic_id,kind,file_name,mime,size_bytes,digest,content,uploaded_by,created_at)
   VALUES(${randomUUID()},${clinic},${doc.kind},${doc.file_name},${doc.mime},${doc.size_bytes},${doc.digest},${doc.content_base64},${actor.id},${doc.created_at})`;
  await tx`INSERT INTO clinic_review_events(id,clinic_id,actor_id,action,reason,created_at)
   VALUES(${randomUUID()},${clinic},${review.reviewer_user_id},'approve',${review.reason},${review.created_at})`;
  await tx`INSERT INTO clinic_owner_activations(application_id,applicant_user_id,clinic_id,membership_id,subscription_id,initial_plan_version_id,idempotency_key)
   VALUES(${application},${actor.id},${clinic},${member},${subscription},${p.id},${b.key})`;
  await tx`UPDATE clinic_owner_applications SET state='activated',revision=revision+1,updated_at=now() WHERE id=${application}`;
  await tx`INSERT INTO audit_events(id,actor_id,clinic_id,action,subject_type,subject_id,outcome)
   VALUES(${randomUUID()},${actor.id},${clinic},'owner_application.activated','clinic_owner_application',${application},'success')`;
  const result=await ownerActivationView(application,actor.id,tx);
  if(!result)fail(500,"ACTIVATION_UNAVAILABLE");
  return {activation:result,replayed:false};
 });
}
