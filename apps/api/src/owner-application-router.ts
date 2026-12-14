import {createHash,randomUUID} from "node:crypto";
import {Router,type Request,type Response,type NextFunction} from "express";
import {fromNodeHeaders} from "better-auth/node";
import {sqlClient} from "@dandanlink/db";
import {auth} from "./auth.js";
import {isStaffAlias,isProvisionedStaff} from "./staff-identity.js";
import {activateOwner,availableOwnerPlans,ownerActivationView,ActivationFault} from "./owner-activation.js";

type R=Request&{applicantId?:string;applicantSessionId?:string};
class Fault extends Error{constructor(public status:number,public code:string){super(code)}}
function fail(status:number,code:string):never{throw new Fault(status,code)}
const run=(fn:(req:R,res:Response)=>Promise<void>)=>(req:R,res:Response,next:NextFunction)=>{fn(req,res).catch(next)};
const editable=(state:string)=>state==="draft"||state==="needs_info";
const countryCodes=new Set(["AD","AE","AF","AG","AI","AL","AM","AO","AQ","AR","AS","AT","AU","AW","AX","AZ","BA","BB","BD","BE","BF","BG","BH","BI","BJ","BL","BM","BN","BO","BQ","BR","BS","BT","BV","BW","BY","BZ","CA","CC","CD","CF","CG","CH","CI","CK","CL","CM","CN","CO","CR","CU","CV","CW","CX","CY","CZ","DE","DJ","DK","DM","DO","DZ","EC","EE","EG","EH","ER","ES","ET","FI","FJ","FK","FM","FO","FR","GA","GB","GD","GE","GF","GG","GH","GI","GL","GM","GN","GP","GQ","GR","GS","GT","GU","GW","GY","HK","HM","HN","HR","HT","HU","ID","IE","IL","IM","IN","IO","IQ","IR","IS","IT","JE","JM","JO","JP","KE","KG","KH","KI","KM","KN","KP","KR","KW","KY","KZ","LA","LB","LC","LI","LK","LR","LS","LT","LU","LV","LY","MA","MC","MD","ME","MF","MG","MH","MK","ML","MM","MN","MO","MP","MQ","MR","MS","MT","MU","MV","MW","MX","MY","MZ","NA","NC","NE","NF","NG","NI","NL","NO","NP","NR","NU","NZ","OM","PA","PE","PF","PG","PH","PK","PL","PM","PN","PR","PS","PT","PW","PY","QA","RE","RO","RS","RU","RW","SA","SB","SC","SD","SE","SG","SH","SI","SJ","SK","SL","SM","SN","SO","SR","SS","ST","SV","SX","SY","SZ","TC","TD","TF","TG","TH","TJ","TK","TL","TM","TN","TO","TR","TT","TV","TW","TZ","UA","UG","UM","US","UY","UZ","VA","VC","VE","VG","VI","VN","VU","WF","WS","YE","YT","ZA","ZM","ZW"]);
const afghanProvinceNames=new Set(["Badakhshan","Badghis","Baghlan","Balkh","Bamyan","Daykundi","Farah","Faryab","Ghazni","Ghor","Helmand","Herat","Jawzjan","Kabul","Kandahar","Kapisa","Khost","Kunar","Kunduz","Laghman","Logar","Nangarhar","Nimruz","Nuristan","Paktia","Paktika","Panjshir","Parwan","Samangan","Sar-e Pol","Takhar","Uruzgan","Wardak","Zabul"]);
const fields={legalName:120,displayName:100,clinicType:20,country:2,province:80,city:80,district:80,address:250,phone:22,email:160,licenseNumber:80,plannedDentistCount:3} as const;
function bodyObject(input:unknown):Record<string,unknown>{
 if(!input||typeof input!=="object"||Array.isArray(input))fail(422,"INVALID_BODY");
 return input as Record<string,unknown>;
}
function keys(body:Record<string,unknown>,allowed:string[]){
 if(Object.keys(body).some(k=>!allowed.includes(k)))fail(422,"UNEXPECTED_FIELD");
}
function id(raw:unknown){
 if(typeof raw!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw))fail(404,"NOT_FOUND");
 return raw;
}
function revision(raw:unknown){
 if(typeof raw!=="number"||!Number.isSafeInteger(raw)||raw<1||raw>=2147483647)fail(422,"INVALID_REVISION");
 return raw;
}
function details(raw:unknown,complete=false){
 const b=bodyObject(raw);keys(b,Object.keys(fields));
 const out:Record<string,string>={};
 for(const [key,max] of Object.entries(fields)){
  const val=b[key]??(key==="country"?"AF":"");
  if(typeof val!=="string"||val.length>max||/[\u0000-\u001f\u007f]/.test(val))fail(422,"INVALID_CLINIC_DETAILS");
  out[key]=val.trim();
 }
 if(!countryCodes.has(out.country))fail(422,"INVALID_COUNTRY");
 if(b.country==="AF"&&out.province&&!afghanProvinceNames.has(out.province))fail(422,"INVALID_PROVINCE");
 if(out.clinicType&&!["solo","office","specialty"].includes(out.clinicType))fail(422,"INVALID_CLINIC_TYPE");
 if(complete){
  if(out.legalName.length<2||out.displayName.length<2||(out.country==="AF"&&out.province.length<2)||out.address.length<5||!out.clinicType||!out.licenseNumber)fail(422,"COMPLETE_CLINIC_DETAILS_REQUIRED");
  if(!(out.country==="AF"?/^(\+93\d{9}|0\d{9}|\+[1-9]\d{7,14})$/:/^\+[1-9]\d{7,14}$/).test(out.phone.replace(/[\s()-]/g,"")))fail(422,"INVALID_PHONE");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email))fail(422,"INVALID_EMAIL");
  if(!/^\d{1,3}$/.test(out.plannedDentistCount)||Number(out.plannedDentistCount)<1||Number(out.plannedDentistCount)>500)fail(422,"INVALID_PLANNED_DENTISTS");
 }
 return out;
}
function document(raw:unknown){
 const b=bodyObject(raw);keys(b,["revision","fileName","contentBase64"]);
 const v=b.contentBase64;
 if(typeof v!=="string"||v.length>2796204||v.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(v))fail(422,"INVALID_DOCUMENT");
 const bytes=Buffer.from(v,"base64");
 if(bytes.length<8||bytes.length>2097152||bytes.toString("base64")!==v)fail(422,"INVALID_FILE_SIZE");
 const mime=bytes.subarray(0,5).toString()==="%PDF-"?"application/pdf":
  bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?"image/png":
  bytes[0]===255&&bytes[1]===216&&bytes[2]===255?"image/jpeg":null;
 if(!mime)fail(415,"DOCUMENT_SIGNATURE_MISMATCH");
 const name=b.fileName;
 if(typeof name!=="string"||name.length>120||!name.trim()||/[\u0000-\u001f\u007f/\\]/.test(name))fail(422,"INVALID_FILENAME");
 const ext=mime==="application/pdf"?".pdf":mime==="image/png"?".png":".jpg";
 const stem=name.replace(/\.[^.]+$/,"").replace(/[^a-zA-Z0-9 _-]/g,"_").slice(0,90)||"license";
 return {fileName:stem+ext,mime,size:bytes.length,digest:createHash("sha256").update(bytes).digest("hex"),base64:v,revision:revision(b.revision)};
}
async function lock(tx:any,application:string,actor:string,rev:number){
 const [row]=await tx`SELECT * FROM clinic_owner_applications WHERE id=${application} AND applicant_user_id=${actor} FOR UPDATE`;
 if(!row)fail(404,"NOT_FOUND");
 if(row.revision!==rev)fail(409,"STALE_REVISION");
 if(!editable(row.state))fail(409,"APPLICATION_LOCKED");
 return row;
}
async function audit(tx:any,actor:string,application:string,action:string){
 await tx`INSERT INTO audit_events(id,actor_id,action,subject_type,subject_id,outcome) VALUES(${randomUUID()},${actor},${action},'clinic_owner_application',${application},'success')`;
}
function view(row:any){return {id:row.id,state:row.state,revision:row.revision,details:row.clinic_details,submittedAt:row.submitted_at,updatedAt:row.updated_at}}
export function ownerApplicationRouter(){
 const api=Router();
 api.use((req:R,res,next)=>{
  res.setHeader("Cache-Control","private, no-store");
  // Cookie-authenticated writes require an explicit trusted Origin. Native clients use bearer.
  if(!["GET","HEAD","OPTIONS"].includes(req.method)&&!req.headers.origin&&(!/^Bearer\s+\S+$/i.test(req.headers.authorization||"")||Boolean(req.headers.cookie))){
   res.locals.ownerApplicationCode="ORIGIN_REQUIRED";res.status(403).json({code:"ORIGIN_REQUIRED"});return;
  }
  void (async()=>{
   const session=await auth.api.getSession({headers:fromNodeHeaders(req.headers)});
   if(!session?.user||!session.session)fail(401,"AUTH_REQUIRED");
   if(session.user.emailVerified!==true||isStaffAlias(session.user.email)||await isProvisionedStaff(session.user.id))fail(403,"EMAIL_VERIFICATION_REQUIRED");
   const [actor]=await sqlClient`SELECT u.id,u.email_verified,EXISTS(SELECT 1 FROM platform_admins a WHERE a.user_id=u.id AND a.revoked_at IS NULL) AS admin,EXISTS(SELECT 1 FROM platform_support_agents a WHERE a.user_id=u.id AND a.revoked_at IS NULL) AS support FROM auth_users u WHERE u.id=${session.user.id}`;
   if(!actor||!actor.email_verified)fail(403,"EMAIL_VERIFICATION_REQUIRED");
   if(actor.admin||actor.support)fail(403,"WORKSPACE_DENIED");
   req.applicantId=actor.id;req.applicantSessionId=session.session.id;next();
  })().catch(next);
 });
 api.get("/",run(async(req,res)=>{
  const rows=await sqlClient`SELECT * FROM clinic_owner_applications WHERE applicant_user_id=${req.applicantId!} ORDER BY created_at DESC LIMIT 50`;
  res.json({applications:rows.map(view)});
 }));
 api.post("/",run(async(req,res)=>{
  const b=bodyObject(req.body);keys(b,[]);
  const actor=req.applicantId!,application=randomUUID();
  const row=await sqlClient.begin(async tx=>{
   await tx`SELECT id FROM auth_users WHERE id=${actor} FOR UPDATE`;
   const [existing]=await tx`SELECT * FROM clinic_owner_applications WHERE applicant_user_id=${actor} AND state IN ('draft','submitted','needs_info','approved_pending_plan')`;
   if(existing)fail(409,"OPEN_APPLICATION_EXISTS");
   const [created]=await tx`INSERT INTO clinic_owner_applications(id,applicant_user_id) VALUES(${application},${actor}) RETURNING *`;
   await audit(tx,actor,application,"owner_application.created");return created;
  });
  res.status(201).json({application:view(row)});
 }));
 api.get("/:id",run(async(req,res)=>{
  const application=id(req.params.id),actor=req.applicantId!;
  const [row]=await sqlClient`SELECT * FROM clinic_owner_applications WHERE id=${application} AND applicant_user_id=${actor}`;
  if(!row)fail(404,"NOT_FOUND");
  const docs=await sqlClient`SELECT id,file_name AS "fileName",mime,size_bytes AS "sizeBytes" FROM clinic_owner_application_evidence WHERE application_id=${application} AND applicant_user_id=${actor} ORDER BY created_at`;
  const reviews=await sqlClient`SELECT decision,reason,created_at AS "createdAt" FROM clinic_owner_application_reviews WHERE application_id=${application} ORDER BY created_at DESC`;
  const plans=row.state==="approved_pending_plan"?await availableOwnerPlans():[];
  const activation=row.state==="activated"?await ownerActivationView(application,actor):null;
  res.json({application:view(row),documents:docs,reviews,plans,activation});
 }));
 api.put("/:id",run(async(req,res)=>{
  const actor=req.applicantId!,application=id(req.params.id),b=bodyObject(req.body);keys(b,["revision","details"]);
  const rev=revision(b.revision),data=details(b.details);
  const row=await sqlClient.begin(async tx=>{
   await lock(tx,application,actor,rev);
   const [updated]=await tx`UPDATE clinic_owner_applications SET clinic_details=${JSON.stringify(data)}::jsonb,revision=revision+1,updated_at=now() WHERE id=${application} RETURNING *`;
   await audit(tx,actor,application,"owner_application.edited");return updated;
  });
  res.json({application:view(row)});
 }));
 api.post("/:id/evidence",run(async(req,res)=>{
  const actor=req.applicantId!,application=id(req.params.id),file=document(req.body),evidence=randomUUID();
  const row=await sqlClient.begin(async tx=>{
   await lock(tx,application,actor,file.revision);
   const [count]=await tx`SELECT count(*)::int AS n FROM clinic_owner_application_evidence WHERE application_id=${application}`;
   if(count.n>=5)fail(409,"DOCUMENT_LIMIT");
   const [duplicate]=await tx`SELECT id FROM clinic_owner_application_evidence WHERE application_id=${application} AND digest=${file.digest}`;
   if(duplicate)fail(409,"DUPLICATE_DOCUMENT");
   await tx`INSERT INTO clinic_owner_application_evidence(id,application_id,applicant_user_id,kind,file_name,mime,size_bytes,digest,storage_reference)
    VALUES(${evidence},${application},${actor},'clinic_license',${file.fileName},${file.mime},${file.size},${file.digest},${"db:"+evidence})`;
   await tx`INSERT INTO clinic_owner_evidence_payloads(evidence_id,content_base64) VALUES(${evidence},${file.base64})`;
   const [updated]=await tx`UPDATE clinic_owner_applications SET revision=revision+1,updated_at=now() WHERE id=${application} RETURNING *`;
   await audit(tx,actor,application,"owner_application.evidence_added");return updated;
  });
  res.status(201).json({application:view(row)});
 }));
 api.delete("/:id/evidence/:evidenceId",run(async(req,res)=>{
  const actor=req.applicantId!,application=id(req.params.id),evidence=id(req.params.evidenceId),b=bodyObject(req.body);keys(b,["revision"]);
  const row=await sqlClient.begin(async tx=>{
   const current=await lock(tx,application,actor,revision(b.revision));
   // Preserve all evidence already submitted for independent review.
   if(current.state!=="draft")fail(409,"REVIEW_EVIDENCE_IMMUTABLE");
   const [doc]=await tx`SELECT id FROM clinic_owner_application_evidence WHERE id=${evidence} AND application_id=${application} AND applicant_user_id=${actor}`;
   if(!doc)fail(404,"NOT_FOUND");
   await tx`DELETE FROM clinic_owner_evidence_payloads WHERE evidence_id=${evidence}`;
   await tx`DELETE FROM clinic_owner_application_evidence WHERE id=${evidence}`;
   const [updated]=await tx`UPDATE clinic_owner_applications SET revision=revision+1,updated_at=now() WHERE id=${application} RETURNING *`;
   await audit(tx,actor,application,"owner_application.draft_evidence_removed");return updated;
  });
  res.json({application:view(row)});
 }));
 api.post("/:id/submit",run(async(req,res)=>{
  const actor=req.applicantId!,application=id(req.params.id),b=bodyObject(req.body);keys(b,["revision","attested"]);
  if(b.attested!==true)fail(422,"ATTESTATION_REQUIRED");
  const row=await sqlClient.begin(async tx=>{
   const current=await lock(tx,application,actor,revision(b.revision));
   details(current.clinic_details,true);
   const [doc]=await tx`SELECT e.id FROM clinic_owner_application_evidence e JOIN clinic_owner_evidence_payloads p ON p.evidence_id=e.id WHERE e.application_id=${application} AND e.applicant_user_id=${actor} AND e.kind='clinic_license' LIMIT 1`;
   if(!doc)fail(422,"LICENSE_REQUIRED");
   const [updated]=await tx`UPDATE clinic_owner_applications SET state='submitted',revision=revision+1,attested_at=now(),submitted_at=now(),updated_at=now() WHERE id=${application} RETURNING *`;
   await audit(tx,actor,application,"owner_application.submitted");return updated;
  });
  res.json({application:view(row)});
 }));
 api.post("/:id/activate",run(async(req,res)=>{
  const result=await activateOwner(id(req.params.id),{id:req.applicantId!,sessionId:req.applicantSessionId!},req.body,details);
  res.status(result.replayed?200:201).json(result);
 }));
 api.use((error:unknown,_req:Request,res:Response,next:NextFunction)=>{
  if(error instanceof Fault||error instanceof ActivationFault){res.locals.ownerApplicationCode=error.code;res.status(error.status).json({code:error.code});return}
  if((error as {code?:string})?.code==="23505"){res.locals.ownerApplicationCode="ACTIVATION_CONFLICT";res.status(409).json({code:"ACTIVATION_CONFLICT"});return;}
  res.locals.ownerApplicationCode="INTERNAL_ERROR";
  if(process.env.NODE_ENV==="test"){const diagnostic=error as {name?:string;code?:string};console.error("PH37 unexpected error",diagnostic?.name||"unknown",diagnostic?.code||"no-sqlstate");}
  next(error);
 });
 return api;
}
