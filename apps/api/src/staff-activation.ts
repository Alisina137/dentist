import {randomUUID,scrypt,timingSafeEqual} from "node:crypto";
import {promisify} from "node:util";
import {Router,type Request,type Response,type NextFunction} from "express";
import {sqlClient} from "@dandanlink/db";
import {auth} from "./auth.js";
import {fromNodeHeaders} from "better-auth/node";
import {surface} from "./platform-access.js";
import {permanentUsername,staffDomain} from "./staff-identity.js";
const derive=promisify(scrypt);
class Fault extends Error{constructor(public status:number,public code:string){super(code)}}
function fail(status:number,code:string):never{throw new Fault(status,code)}
const invalid=()=>fail(401,"INVALID_OR_EXPIRED_STAFF_CREDENTIALS");
// Random 144-bit secrets, bounded password lengths and bounded concurrent KDF work.
// In-memory rate limit is a secondary abuse control, not credential security.
const buckets=new Map<string,{count:number;expires:number}>();let inflight=0;
function rate(req:Request){
 const now=Date.now(),key=req.ip||"unknown";
 for(const [k,v] of buckets)if(v.expires<=now)buckets.delete(k);
 const b=buckets.get(key);
 if(b&&b.count>=10||!b&&buckets.size>=10000||inflight>=8)fail(429,"TRY_AGAIN_LATER");
 if(b)b.count++;else buckets.set(key,{count:1,expires:now+60000});
}
async function matches(password:string,stored:string){
 const parts=stored.split(":");
 const valid=parts.length===4&&parts[0]==="scrypt"&&parts[1]==="v1"&&/^[a-f0-9]{32}$/.test(parts[2])&&/^[a-f0-9]{128}$/.test(parts[3]);
 const actual=await derive(password,valid?parts[2]:"00000000000000000000000000000000",64) as Buffer;
 return valid&&timingSafeEqual(actual,Buffer.from(parts[3],"hex"));
}
export function staffActivationRouter(){
 const router=Router();
 router.post("/",(req:Request,res:Response,next:NextFunction)=>{void(async()=>{
  res.setHeader("Cache-Control","private, no-store, max-age=0");
  const origin=req.headers.origin;
  if(origin&&origin!==(process.env.CLINIC_WEB_URL||"http://localhost:3001"))fail(403,"CLINIC_WORKSPACE_REQUIRED");
  if(req.headers.cookie||req.headers.authorization)fail(409,"SIGN_OUT_BEFORE_ACTIVATION");
  const b=req.body;
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["temporaryUsername","temporaryPassword","username","password"].includes(k)))fail(422,"INVALID_BODY");
  const temporaryUsername=typeof b.temporaryUsername==="string"?b.temporaryUsername.trim().toLowerCase():"";
  const temporaryPassword=b.temporaryPassword,username=permanentUsername(b.username),password=b.password;
  if(!/^staff-[a-f0-9]{24}$/.test(temporaryUsername)||typeof temporaryPassword!=="string"||!/^[A-Za-z0-9_-]{24}$/.test(temporaryPassword))invalid();
  if(!username||username===temporaryUsername)fail(422,"INVALID_NEW_USERNAME");
  if(typeof password!=="string"||password.length<12||password.length>128||password===temporaryPassword||password.toLowerCase()===username||!password.trim())fail(422,"INVALID_NEW_PASSWORD");
  rate(req);inflight++;
  try{
   const [candidate]=await sqlClient`SELECT id,clinic_id,membership_id,temporary_password_hash FROM clinic_staff_credentials
    WHERE lower(temporary_username)=${temporaryUsername} AND state='pending' AND expires_at>now()`;
   if(!await matches(temporaryPassword,candidate?.temporary_password_hash||"")||!candidate)invalid();
   const hash=await (await auth.$context).password.hash(password);
   const alias=username+staffDomain;
   await sqlClient.begin(async tx=>{
    // Same lock order as issuance/reissue; all grants are derived from stored rows.
    const [clinic]=await tx`SELECT id,owner_user_id,status FROM clinics WHERE id=${candidate.clinic_id} FOR UPDATE`;
    if(!clinic||clinic.status!=="approved")invalid();
    const [member]=await tx`SELECT id,user_id,role,status FROM clinic_memberships WHERE id=${candidate.membership_id} AND clinic_id=${clinic.id} FOR UPDATE`;
    if(!member||member.status!=="suspended"||!["dentist","receptionist","assistant"].includes(member.role))invalid();
    if(member.role==="receptionist"&&surface(fromNodeHeaders(req.headers))!=="clinic-web")fail(403,"RECEPTIONIST_WEB_ONLY");
    const [credential]=await tx`SELECT * FROM clinic_staff_credentials WHERE id=${candidate.id} AND membership_id=${member.id} AND clinic_id=${clinic.id}
      AND user_id=${member.user_id} AND state='pending' AND expires_at>now() FOR UPDATE`;
    if(!credential||credential.temporary_password_hash!==candidate.temporary_password_hash)invalid();
    const [owner]=await tx`SELECT id FROM clinic_memberships WHERE clinic_id=${clinic.id} AND user_id=${clinic.owner_user_id} AND user_id=${credential.issued_by_user_id} AND role='owner' AND status='active' FOR SHARE`;
    if(!owner)invalid();
    const [plan]=await tx`SELECT s.clinic_id FROM clinic_subscriptions s WHERE s.clinic_id=${clinic.id} AND ((s.status='active' AND s.current_period_ends_at>now()) OR (s.status='trialing' AND s.trial_ends_at>now())) FOR SHARE`;
    if(!plan)invalid();
    const [user]=await tx`SELECT id,email,name FROM auth_users WHERE id=${member.user_id} AND email_verified=false FOR UPDATE`;
    if(!user||user.email!=="provisioned-"+member.user_id+staffDomain)invalid();
    const [existing]=await tx`SELECT 1 FROM auth_accounts WHERE user_id=${member.user_id} LIMIT 1`;if(existing)invalid();
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${alias},0))`;
    const [taken]=await tx`SELECT 1 FROM auth_users WHERE lower(email)=${alias} LIMIT 1`;if(taken)fail(409,"USERNAME_UNAVAILABLE");
    // This is a reserved, non-deliverable login alias, not a verified personal mailbox.
    // The flag enables Better Auth credential login only; patient/owner flows explicitly exclude staff aliases.
    await tx`UPDATE auth_users SET email=${alias},email_verified=true,updated_at=now() WHERE id=${member.user_id}`;
    await tx`INSERT INTO auth_accounts(id,account_id,provider_id,user_id,password) VALUES(${randomUUID()},${member.user_id},'credential',${member.user_id},${hash})`;
    await tx`DELETE FROM auth_sessions WHERE user_id=${member.user_id}`;
    const [consumed]=await tx`UPDATE clinic_staff_credentials SET state='consumed',consumed_at=now() WHERE id=${credential.id} AND state='pending' AND expires_at>now() RETURNING id`;if(!consumed)invalid();
    await tx`UPDATE clinic_memberships SET status='active',suspended_at=NULL,reason=NULL,changed_at=now(),clinician_enabled=false WHERE id=${member.id}`;
    if(member.role==="dentist")await tx`INSERT INTO clinic_dentist_drafts(membership_id,clinic_id,user_id,display_name,updated_by) VALUES(${member.id},${clinic.id},${member.user_id},${user.name},${member.user_id}) ON CONFLICT(membership_id) DO NOTHING`;
    await tx`INSERT INTO audit_events(id,actor_id,clinic_id,action,subject_type,subject_id,outcome) VALUES(${randomUUID()},${member.user_id},${clinic.id},'staff.credentials.consumed','staff',${member.id},'success')`;
   });
   // Never issue a bearer or cookie during credential exchange. Sign in again with the new credentials.
   res.status(200).json({activated:true});
  }finally{inflight--}
 })().catch(next)});
 router.use((error:unknown,_req:Request,res:Response,next:NextFunction)=>{
  if(error instanceof Fault){res.status(error.status).json({code:error.code});return}
  if((error as any)?.code==="23505"){res.status(409).json({code:"USERNAME_UNAVAILABLE"});return}
  next(error);
 });return router;
}
