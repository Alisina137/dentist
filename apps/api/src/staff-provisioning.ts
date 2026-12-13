import {randomBytes,randomUUID,scrypt} from "node:crypto";
import {promisify} from "node:util";
import {Router,type Response,type NextFunction} from "express";
import {sqlClient} from "@dandanlink/db";
import {authStaff,permission,fail,required,type StaffRequest} from "./staff-access.js";
const derive=promisify(scrypt);
const roles=["dentist","receptionist","assistant"];
const run=(fn:(req:StaffRequest,res:Response)=>Promise<void>)=>(req:StaffRequest,res:Response,next:NextFunction)=>{fn(req,res).catch(next)};
const root=(req:StaffRequest)=>String(req.params.clinicId);
async function issue(){
 const password=randomBytes(18).toString("base64url"),salt=randomBytes(16).toString("hex"),key=await derive(password,salt,64) as Buffer;
 return {username:"staff-"+randomBytes(12).toString("hex"),password,hash:"scrypt:v1:"+salt+":"+key.toString("hex")};
}
async function authorize(tx:any,cid:string,actor:string,requirePlan=true){
 const [c]=await tx`SELECT id,owner_user_id,status FROM clinics WHERE id=${cid} FOR UPDATE`;
 if(!c||c.owner_user_id!==actor||c.status!=="approved")fail(403,"OWNER_REQUIRED");
 const [m]=await tx`SELECT id FROM clinic_memberships WHERE clinic_id=${cid} AND user_id=${actor} AND role='owner' AND status='active' FOR UPDATE`;
 if(!m)fail(403,"OWNER_REQUIRED");
 const [u]=await tx`SELECT u.id FROM auth_users u JOIN auth_two_factors f ON f.user_id=u.id WHERE u.id=${actor} AND u.email_verified AND u.two_factor_enabled AND f.verified AND NOT EXISTS(SELECT 1 FROM platform_admins a WHERE a.user_id=u.id AND a.revoked_at IS NULL) AND NOT EXISTS(SELECT 1 FROM platform_support_agents a WHERE a.user_id=u.id AND a.revoked_at IS NULL) FOR SHARE OF u,f`;
 if(!u)fail(403,"STAFF_MFA_REQUIRED");
 if(!requirePlan)return null;
 const [plan]=await tx`SELECT p.staff_limit FROM clinic_subscriptions s JOIN platform_plan_versions p ON p.id=s.plan_version_id
 WHERE s.clinic_id=${cid} AND ((s.status='trialing' AND s.trial_ends_at>now()) OR (s.status='active' AND s.current_period_ends_at>now())) FOR SHARE OF s,p`;
 if(!plan)fail(403,"ACTIVE_SUBSCRIPTION_REQUIRED");
 return Number(plan.staff_limit);
}
async function log(tx:any,cid:string,actor:string,action:string,mid:string){
 await tx`INSERT INTO audit_events(id,actor_id,clinic_id,action,subject_type,subject_id,outcome) VALUES(${randomUUID()},${actor},${cid},${action},'staff',${mid},'success')`;
}
async function store(tx:any,cid:string,actor:string,uid:string,mid:string,secret:Awaited<ReturnType<typeof issue>>){
 const id=randomUUID();
 const [row]=await tx`INSERT INTO clinic_staff_credentials(id,clinic_id,user_id,membership_id,issued_by_user_id,temporary_username,temporary_password_hash,expires_at)
 VALUES(${id},${cid},${uid},${mid},${actor},${secret.username},${secret.hash},now()+interval '24 hours') RETURNING expires_at AS "expiresAt"`;
 return {id,membershipId:mid,temporaryUsername:secret.username,temporaryPassword:secret.password,expiresAt:row.expiresAt};
}
export function staffProvisioningRouter(){
 const router=Router({mergeParams:true});router.use(authStaff);
 router.use((_req,res,next)=>{res.setHeader("Cache-Control","private, no-store, max-age=0");next()});
 router.get("/",run(async(req,res)=>{
  const cid=root(req),ctx=await permission(req,cid,"staff.read");
  if(ctx.role!=="owner")fail(403,"OWNER_REQUIRED");
  const rows=await sqlClient`SELECT DISTINCT ON (c.membership_id) c.id,c.membership_id AS "membershipId",u.name,m.role,m.status AS "membershipStatus",
   CASE WHEN c.state='pending' AND c.expires_at<=now() THEN 'expired' ELSE c.state END AS state,c.created_at AS "createdAt",c.expires_at AS "expiresAt"
   FROM clinic_staff_credentials c JOIN clinic_memberships m ON m.id=c.membership_id AND m.clinic_id=c.clinic_id AND m.user_id=c.user_id
   JOIN auth_users u ON u.id=c.user_id WHERE c.clinic_id=${cid} ORDER BY c.membership_id,c.created_at DESC,c.id DESC LIMIT 500`;
  res.json({credentials:rows});
 }));
 router.post("/",run(async(req,res)=>{
  const cid=root(req),actor=req.actor!.id;
  const ctx=await permission(req,cid,"staff.invite",true);if(ctx.role!=="owner")fail(403,"OWNER_REQUIRED");
  const b=req.body;if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["name","role"].includes(k)))fail(422,"INVALID_BODY");
  const name=required(b.name,2,120,"NAME");if(/[\u0000-\u001f\u007f]/.test(name))fail(422,"INVALID_NAME");
  const role=b.role;if(typeof role!=="string"||!roles.includes(role))fail(403,"ROLE_CEILING");
  const secret=await issue(),uid=randomUUID(),mid=randomUUID();
  const result=await sqlClient.begin(async tx=>{
   const limit=await authorize(tx,cid,actor);
   const [count]=await tx`SELECT count(*)::int AS seats FROM clinic_memberships WHERE clinic_id=${cid} AND status IN ('active','suspended')`;
   if(count.seats>=limit!)fail(409,"PLAN_STAFF_LIMIT");
   // No Better Auth credential account or session exists before first-login activation.
   await tx`INSERT INTO auth_users(id,name,email,email_verified) VALUES(${uid},${name},${"provisioned-"+uid+"@staff.dandanlink.invalid"},false)`;
   await tx`INSERT INTO clinic_memberships(id,clinic_id,user_id,role,status,clinician_enabled,invited_by,suspended_at,reason)
    VALUES(${mid},${cid},${uid},${role},'suspended',false,${actor},now(),'First-login setup required')`;
   const issued=await store(tx,cid,actor,uid,mid,secret);
   await log(tx,cid,actor,"staff.credentials.issued",mid);return issued;
  });
  res.status(201).json({credential:result});
 }));
 router.post("/:membershipId/reissue",run(async(req,res)=>{
  const cid=root(req),actor=req.actor!.id,mid=String(req.params.membershipId);
  const ctx=await permission(req,cid,"staff.manage",true);if(ctx.role!=="owner")fail(403,"OWNER_REQUIRED");
  const secret=await issue();
  const result=await sqlClient.begin(async tx=>{
   await authorize(tx,cid,actor);
   const [m]=await tx`SELECT id,user_id,role,status FROM clinic_memberships WHERE id=${mid} AND clinic_id=${cid} FOR UPDATE`;
   if(!m)fail(404,"STAFF_NOT_FOUND");
   if(m.status!=="suspended"||!roles.includes(m.role))fail(409,"STAFF_NOT_PENDING");
   const [previous]=await tx`SELECT id,state FROM clinic_staff_credentials WHERE membership_id=${mid} AND clinic_id=${cid} ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE`;
   if(!previous||previous.state==="consumed")fail(409,"STAFF_NOT_PENDING");
   await tx`UPDATE clinic_staff_credentials SET state='expired' WHERE membership_id=${mid} AND state='pending' AND expires_at<=now()`;
   await tx`UPDATE clinic_staff_credentials SET state='revoked',revoked_at=now() WHERE membership_id=${mid} AND state='pending'`;
   const issued=await store(tx,cid,actor,m.user_id,mid,secret);
   await log(tx,cid,actor,"staff.credentials.reissued",mid);return issued;
  });
  res.status(201).json({credential:result});
 }));
 router.post("/:membershipId/revoke",run(async(req,res)=>{
  const cid=root(req),actor=req.actor!.id,mid=String(req.params.membershipId);
  const ctx=await permission(req,cid,"staff.manage",true);if(ctx.role!=="owner")fail(403,"OWNER_REQUIRED");
  await sqlClient.begin(async tx=>{
   await authorize(tx,cid,actor,false);
   const [m]=await tx`SELECT id,user_id,status FROM clinic_memberships WHERE id=${mid} AND clinic_id=${cid} FOR UPDATE`;
   if(!m)fail(404,"STAFF_NOT_FOUND");
   const [c]=await tx`SELECT state FROM clinic_staff_credentials WHERE membership_id=${mid} ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE`;
   if(!c||c.state==="consumed"||m.status!=="suspended")fail(409,"STAFF_NOT_PENDING");
   await tx`UPDATE clinic_staff_credentials SET state='revoked',revoked_at=now() WHERE membership_id=${mid} AND state='pending'`;
   await tx`UPDATE clinic_memberships SET status='revoked',revoked_at=now(),suspended_at=NULL,changed_at=now(),reason='Provisioning cancelled' WHERE id=${mid}`;
   await tx`DELETE FROM auth_sessions WHERE user_id=${m.user_id}`;
   await log(tx,cid,actor,"staff.credentials.revoked",mid);
  });
  res.json({revoked:true});
 }));
 return router;
}
