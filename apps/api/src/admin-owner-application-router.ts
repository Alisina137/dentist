import {createHash,randomUUID} from "node:crypto";
import {Router,type Request,type Response,type NextFunction} from "express";
import {fromNodeHeaders} from "better-auth/node";
import {sqlClient} from "@dandanlink/db";
import {auth} from "./auth.js";
import {OpsFault,opsFail,privateOps} from "./ops-access.js";

type R=Request&{reviewer?:{id:string;sessionId:string}};
const run=(fn:(req:R,res:Response)=>Promise<void>)=>(req:R,res:Response,next:NextFunction)=>{fn(req,res).catch(next)};
const adminOrigin=()=>process.env.ADMIN_WEB_URL||"http://localhost:3000";
const statuses=["submitted","needs_info","rejected","approved_pending_plan","activated"];
function id(raw:unknown){
 if(typeof raw!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw))opsFail(404,"NOT_FOUND");
 return raw;
}
function pageNumber(value:unknown){
 if(value===undefined)return 1;
 if(typeof value!=="string"||!/^\d{1,4}$/.test(value)||Number(value)<1||Number(value)>1000)opsFail(422,"INVALID_PAGE");
 return Number(value);
}
function reviewBody(input:unknown){
 if(!input||typeof input!=="object"||Array.isArray(input))opsFail(422,"INVALID_REVIEW");
 const b=input as Record<string,unknown>;
 if(Object.keys(b).some(k=>!["revision","decision","reason","confirmation","evidenceChecked"].includes(k)))opsFail(422,"UNEXPECTED_FIELD");
 if(typeof b.revision!=="number"||!Number.isSafeInteger(b.revision)||b.revision<1||b.revision>=2147483647)opsFail(422,"INVALID_REVISION");
 if(b.decision!=="approve"&&b.decision!=="reject"&&b.decision!=="needs_info")opsFail(422,"INVALID_DECISION");
 if(typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.trim().length>1000||/[\u0000-\u001f\u007f]/.test(b.reason))opsFail(422,"REASON_REQUIRED");
 if(typeof b.confirmation!=="string"||b.confirmation.trim().length<2||b.confirmation.length>100)opsFail(422,"CONFIRMATION_REQUIRED");
 if(b.decision==="approve"&&b.evidenceChecked!==true)opsFail(422,"EVIDENCE_CHECK_REQUIRED");
 return {revision:b.revision,decision:b.decision,reason:b.reason.trim(),confirmation:b.confirmation.trim()};
}
async function requireCurrentAdmin(tx:any,reviewer:{id:string;sessionId:string}){
 const [row]=await tx`SELECT a.user_id FROM platform_admins a JOIN auth_users u ON u.id=a.user_id
 JOIN auth_two_factors f ON f.user_id=u.id JOIN auth_sessions s ON s.user_id=u.id
 WHERE a.user_id=${reviewer.id} AND a.revoked_at IS NULL AND u.email_verified AND u.two_factor_enabled AND f.verified
 AND s.id=${reviewer.sessionId} AND s.expires_at>now() FOR SHARE OF a,u,f,s`;
 if(!row)opsFail(403,"ADMIN_MFA_REQUIRED");
}
async function audit(tx:any,actor:string,action:string,subject:string){
 await tx`INSERT INTO audit_events(id,actor_id,action,subject_type,subject_id,outcome)
 VALUES(${randomUUID()},${actor},${action},'clinic_owner_application',${subject},'success')`;
}
function checkedBytes(doc:any){
 if(typeof doc.content_base64!=="string"||doc.content_base64.length>2796204)opsFail(409,"EVIDENCE_UNAVAILABLE");
 const bytes=Buffer.from(doc.content_base64,"base64");
 if(bytes.length!==doc.size_bytes||bytes.length<8||bytes.length>2097152||bytes.toString("base64")!==doc.content_base64||
  createHash("sha256").update(bytes).digest("hex")!==doc.digest)opsFail(409,"EVIDENCE_INTEGRITY_FAILED");
 const mime=bytes.subarray(0,5).toString()==="%PDF-"?"application/pdf":bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?"image/png":bytes[0]===255&&bytes[1]===216&&bytes[2]===255?"image/jpeg":null;
 if(!mime||mime!==doc.mime)opsFail(409,"EVIDENCE_INTEGRITY_FAILED");
 return bytes;
}
export function adminOwnerApplicationRouter(){
 const api=Router();
 api.use((req:R,res,next)=>{
  privateOps(res);
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","no-referrer");
  // This review surface uses the admin web cookie, never mobile bearer auth.
  // Origin restricts browser cross-site requests; it is not a substitute for authentication.
  void (async()=>{
   if(req.headers.authorization)opsFail(403,"ADMIN_WEB_SESSION_REQUIRED");
   if(req.headers.origin!==adminOrigin())opsFail(403,"ORIGIN_DENIED");
   const s=await auth.api.getSession({headers:fromNodeHeaders(req.headers)});
   if(!s?.user||!s.session)opsFail(401,"AUTH_REQUIRED");
   if(!s.user.emailVerified||!s.user.twoFactorEnabled)opsFail(403,"ADMIN_MFA_REQUIRED");
   req.reviewer={id:s.user.id,sessionId:s.session.id};
   await sqlClient.begin(async tx=>{await requireCurrentAdmin(tx,req.reviewer!)});
   next();
  })().catch(next);
 });
 api.get("/",run(async(req,res)=>{
  const state=req.query.state??"submitted";
  if(typeof state!=="string"||(state!=="all"&&!statuses.includes(state)))opsFail(422,"INVALID_STATE");
  const page=pageNumber(req.query.page),q=req.query.q??"";
  if(typeof q!=="string"||q.length>100||/[\u0000-\u001f\u007f]/.test(q))opsFail(422,"INVALID_SEARCH");
  const pattern="%"+q.trim()+"%",offset=(page-1)*20;
  const data=await sqlClient.begin(async tx=>{
   await requireCurrentAdmin(tx,req.reviewer!);
   const [count]=await tx`SELECT count(*)::int AS total FROM clinic_owner_applications WHERE state<>'draft'
    AND (${state}='all' OR state=${state}) AND (clinic_details->>'displayName' ILIKE ${pattern} OR clinic_details->>'legalName' ILIKE ${pattern} OR clinic_details->>'city' ILIKE ${pattern} OR clinic_details->>'province' ILIKE ${pattern})`;
   const applications=await tx`SELECT id,state,revision,clinic_details->>'displayName' AS "displayName",
    clinic_details->>'city' AS city,clinic_details->>'province' AS province,submitted_at AS "submittedAt",updated_at AS "updatedAt"
    FROM clinic_owner_applications WHERE state<>'draft' AND (${state}='all' OR state=${state})
    AND (clinic_details->>'displayName' ILIKE ${pattern} OR clinic_details->>'legalName' ILIKE ${pattern} OR clinic_details->>'city' ILIKE ${pattern} OR clinic_details->>'province' ILIKE ${pattern})
    ORDER BY submitted_at DESC,id DESC LIMIT 20 OFFSET ${offset}`;
   const counts=await tx`SELECT state,count(*)::int AS total FROM clinic_owner_applications WHERE state<>'draft' GROUP BY state`;
   return {applications,total:count.total,page,pageSize:20,counts};
  });
  res.json(data);
 }));
 api.get("/:id",run(async(req,res)=>{
  const application=id(req.params.id),reviewer=req.reviewer!;
  const data=await sqlClient.begin(async tx=>{
   await requireCurrentAdmin(tx,reviewer);
   const [row]=await tx`SELECT a.id,a.state,a.revision,a.clinic_details AS details,a.submitted_at AS "submittedAt",a.attested_at AS "attestedAt",
    u.name AS "applicantName",u.email AS "applicantEmail",u.email_verified AS "applicantVerified",a.applicant_user_id AS applicant
    FROM clinic_owner_applications a JOIN auth_users u ON u.id=a.applicant_user_id WHERE a.id=${application} AND a.state<>'draft'`;
   if(!row)opsFail(404,"NOT_FOUND");
   const documents=await tx`SELECT e.id,e.kind,e.file_name AS "fileName",e.mime,e.size_bytes AS "sizeBytes",e.created_at AS "createdAt",
    EXISTS(SELECT 1 FROM clinic_owner_evidence_payloads p WHERE p.evidence_id=e.id) AS available
    FROM clinic_owner_application_evidence e WHERE e.application_id=${application} ORDER BY e.created_at,e.id`;
   const reviews=await tx`SELECT r.decision,r.reason,r.application_revision AS revision,r.created_at AS "createdAt",u.name AS "reviewerName"
    FROM clinic_owner_application_reviews r JOIN auth_users u ON u.id=r.reviewer_user_id WHERE r.application_id=${application} ORDER BY r.created_at DESC,r.id DESC`;
   const {applicant,...safe}=row;
   return {application:{...safe,canReview:row.state==="submitted"&&applicant!==reviewer.id},documents,reviews};
  });
  res.json(data);
 }));
 api.get("/:id/evidence/:evidenceId",run(async(req,res)=>{
  const application=id(req.params.id),evidence=id(req.params.evidenceId),reviewer=req.reviewer!;
  const result=await sqlClient.begin(async tx=>{
   await requireCurrentAdmin(tx,reviewer);
   const [row]=await tx`SELECT e.file_name,e.mime,e.size_bytes,e.digest,p.content_base64
    FROM clinic_owner_application_evidence e JOIN clinic_owner_applications a ON a.id=e.application_id
    JOIN clinic_owner_evidence_payloads p ON p.evidence_id=e.id WHERE a.id=${application} AND e.id=${evidence} AND a.state<>'draft'`;
   if(!row)opsFail(404,"NOT_FOUND");
   const bytes=checkedBytes(row);
   await audit(tx,reviewer.id,"owner_application.evidence_downloaded",application);
   return {bytes,name:String(row.file_name).replace(/[^a-zA-Z0-9._ -]/g,"_").slice(0,120)||"license"};
  });
  res.setHeader("Content-Disposition",'attachment; filename="'+result.name+'"');
  res.setHeader("Content-Security-Policy","default-src 'none'; sandbox");
  res.type("application/octet-stream").send(result.bytes);
 }));
 api.post("/:id/review",run(async(req,res)=>{
  const application=id(req.params.id),reviewer=req.reviewer!,b=reviewBody(req.body);
  const data=await sqlClient.begin(async tx=>{
   await requireCurrentAdmin(tx,reviewer);
   const [row]=await tx`SELECT a.*,u.email_verified FROM clinic_owner_applications a JOIN auth_users u ON u.id=a.applicant_user_id
    WHERE a.id=${application} AND a.state<>'draft' FOR UPDATE OF a FOR SHARE OF u`;
   if(!row)opsFail(404,"NOT_FOUND");
   if(row.applicant_user_id===reviewer.id)opsFail(403,"SELF_REVIEW_DENIED");
   if(row.state!=="submitted")opsFail(409,"APPLICATION_NOT_SUBMITTED");
   if(row.revision!==b.revision)opsFail(409,"STALE_REVISION");
   if(row.clinic_details?.displayName!==b.confirmation)opsFail(422,"CONFIRMATION_MISMATCH");
   if(b.decision==="approve"&&(row.clinic_details?.country||"AF")!=="AF")opsFail(409,"COUNTRY_ACTIVATION_NOT_AVAILABLE");
   if(b.decision==="approve"){
    if(!row.email_verified)opsFail(409,"APPLICANT_EMAIL_UNVERIFIED");
    const docs=await tx`SELECT e.mime,e.size_bytes,e.digest,p.content_base64 FROM clinic_owner_application_evidence e
     LEFT JOIN clinic_owner_evidence_payloads p ON p.evidence_id=e.id WHERE e.application_id=${application} AND e.applicant_user_id=${row.applicant_user_id} AND e.kind='clinic_license'`;
    if(!docs.length)opsFail(409,"LICENSE_REQUIRED");
    for(const doc of docs)checkedBytes(doc);
   }
   const state=b.decision==="approve"?"approved_pending_plan":b.decision==="reject"?"rejected":"needs_info";
   const reviewId=randomUUID();
   await tx`INSERT INTO clinic_owner_application_reviews(id,application_id,application_revision,reviewer_user_id,decision,reason)
    VALUES(${reviewId},${application},${b.revision},${reviewer.id},${b.decision},${b.reason})`;
   const [updated]=await tx`UPDATE clinic_owner_applications SET state=${state},revision=revision+1,updated_at=now() WHERE id=${application}
    RETURNING id,state,revision,updated_at AS "updatedAt"`;
   await audit(tx,reviewer.id,"owner_application.review."+b.decision,application);
   return {application:updated,reviewId};
  });
  res.json(data);
 }));
 api.use((error:unknown,_req:Request,res:Response,next:NextFunction)=>{
  if(error instanceof OpsFault){privateOps(res);res.status(error.status).json({code:error.code});return}
  const code=(error as {code?:string})?.code;
  if(code==="23505"){res.status(409).json({code:"REVIEW_CONFLICT"});return}
  if(process.env.NODE_ENV==="test")console.error("PH38 unexpected error",(error as {name?:string})?.name||"unknown",code||"no-sqlstate");
  next(error);
 });
 return api;
}
