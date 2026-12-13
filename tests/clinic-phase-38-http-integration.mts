import assert from "node:assert/strict";
import {randomUUID,createHmac} from "node:crypto";
import {sqlClient} from "../packages/db/src/client.js";
if(process.env.NODE_ENV!=="test"||!process.env.DATABASE_URL?.includes("/dandan_test"))throw Error("Test database required");
const base="http://localhost:4000",root="/v1/admin/owner-applications",appRoot="/v1/owner-applications",adminOrigin="http://localhost:3000",patientOrigin="http://localhost:3002",tag=randomUUID(),password="Dandan-Phase38-SyntheticPassword!";
type Result={status:number;data:any;headers:Headers;bytes:Buffer;operation:string};
async function call(path:string,method="GET",body?:unknown,cookie="",origin=adminOrigin,bearer=""):Promise<Result>{
 const headers:Record<string,string>={origin,...(cookie?{cookie}:{}),...(bearer?{authorization:"Bearer "+bearer}:{}),...(body===undefined?{}:{"content-type":"application/json"})};
 const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:"manual"});
 const bytes=Buffer.from(await r.arrayBuffer());let data:any={};if(r.headers.get("content-type")?.includes("json"))data=JSON.parse(bytes.toString("utf8"));
 return {status:r.status,data,headers:r.headers,bytes,operation:method+" "+path.replace(/\/[a-f0-9-]{36}(?=\/|$)/ig,"/:id")};
}
function ok(r:Result,status:number){assert.equal(r.status,status,r.operation+" "+JSON.stringify(r.data).slice(0,300));return r.data}
function cookie(r:Result){return r.headers.getSetCookie().map(x=>x.split(";")[0]).join("; ")}
function totp(uri:string){
 const secret=new URL(uri).searchParams.get("secret");assert.ok(secret);
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",bytes:number[]=[];let bits=0,value=0;
 for(const char of secret.toUpperCase().replaceAll("=","")){const n=alphabet.indexOf(char);if(n<0)continue;value=(value<<5)|n;bits+=5;if(bits>=8){bits-=8;bytes.push((value>>>bits)&255)}}
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const mac=createHmac("sha1",Buffer.from(bytes)).update(counter).digest();return String((mac.readUInt32BE(mac[mac.length-1]&15)&0x7fffffff)%1000000).padStart(6,"0");
}
async function signup(label:string){
 const email=tag+"-"+label+"@example.invalid";
 const r=await call("/api/auth/sign-up/email","POST",{name:"Synthetic "+label,email,password,callbackURL:patientOrigin+"/verify"},"",patientOrigin);
 assert.ok([200,201].includes(r.status),"signup failed");
 const [row]=await sqlClient`UPDATE auth_users SET email_verified=true WHERE email=${email} RETURNING id`;assert.ok(row);
 const signed=await call("/api/auth/sign-in/email","POST",{email,password},"",patientOrigin);ok(signed,200);
 const bearer=signed.headers.get("set-auth-token");assert.ok(bearer);
 return {id:String(row.id),email,cookie:cookie(signed),bearer};
}
async function enroll(admin:Awaited<ReturnType<typeof signup>>){
 await sqlClient`INSERT INTO platform_admins(user_id) VALUES(${admin.id})`;
 ok(await call(root,"GET",undefined,admin.cookie),403);
 const setup=await call("/api/auth/two-factor/enable","POST",{password,method:"totp"},admin.cookie);
 const uri=ok(setup,200).totpURI;assert.ok(uri);
 const first=await call("/api/auth/two-factor/verify-totp","POST",{code:totp(uri)},cookie(setup)||admin.cookie);ok(first,200);
 // Reauthenticate, proving password-only MFA challenges cannot access review.
 const challenge=await call("/api/auth/sign-in/email","POST",{email:admin.email,password},"",adminOrigin);ok(challenge,200);
 assert.equal(challenge.headers.get("set-auth-token"),null);
 const c=cookie(challenge);assert.ok(c);
 const denied=await call(root,"GET",undefined,c);assert.ok([401,403].includes(denied.status));
 const verified=await call("/api/auth/two-factor/verify-totp","POST",{code:totp(uri),trustDevice:false},c);ok(verified,200);
 const signed=cookie(verified);assert.ok(signed);
 const token=verified.headers.get("set-auth-token");assert.ok(token);
 return {...admin,cookie:signed,bearer:token};
}
const pdf=Buffer.from("%PDF-1.4\n%%EOF");
const applicantCall=(path:string,method:string,body:unknown,who:Awaited<ReturnType<typeof signup>>)=>call(path,method,body,"",patientOrigin,who.bearer);
async function apply(who:Awaited<ReturnType<typeof signup>>,name:string){
 const draft=ok(await applicantCall(appRoot,"POST",{},who),201).application;
 const path=appRoot+"/"+draft.id;
 const details={legalName:name,displayName:name,clinicType:"office",province:"Kabul",city:"Kabul",district:"",address:"Synthetic address",phone:"0700123456",email:"test@example.invalid",licenseNumber:"SYNTHETIC-"+tag,plannedDentistCount:"2"};
 const saved=ok(await applicantCall(path,"PUT",{revision:draft.revision,details},who),200).application;
 const uploaded=ok(await applicantCall(path+"/evidence","POST",{revision:saved.revision,fileName:"license.pdf",contentBase64:pdf.toString("base64")},who),201).application;
 const read=ok(await applicantCall(path,"GET",undefined,who),200);
 return {draft:uploaded,doc:read.documents[0],path,name};
}
async function submit(who:Awaited<ReturnType<typeof signup>>,app:Awaited<ReturnType<typeof apply>>,revision=app.draft.revision){
 return ok(await applicantCall(app.path+"/submit","POST",{revision,attested:true},who),200).application;
}
try{
 const applicant=await signup("applicant"),deniedApplicant=await signup("denied"),plain=await signup("ordinary");
 const admin=await enroll(await signup("reviewer"));
 ok(await call(root),401);ok(await call(root,"GET",undefined,plain.cookie),403);
 ok(await call(root,"GET",undefined,admin.cookie,patientOrigin),403);
 ok(await call(root,"GET",undefined,"",adminOrigin,admin.bearer),403);
 ok(await call(root+"?state=draft","GET",undefined,admin.cookie),422);
 const first=await apply(applicant,"Synthetic P38 "+tag);
 const second=await apply(deniedApplicant,"Synthetic P38 denied "+tag);
 const path=root+"/"+first.draft.id,otherPath=root+"/"+second.draft.id;
 ok(await call(path,"GET",undefined,admin.cookie),404);
 ok(await call(path+"/evidence/"+first.doc.id,"GET",undefined,admin.cookie),404);
 let current=await submit(applicant,first);const other=await submit(deniedApplicant,second);
 const queue=ok(await call(root+"?q="+encodeURIComponent(tag),"GET",undefined,admin.cookie),200);
 assert.equal(queue.total,2);assert.equal(queue.applications.length,2);
 assert.ok(!JSON.stringify(queue).includes(applicant.email));
 const detail=ok(await call(path,"GET",undefined,admin.cookie),200);
 assert.equal(detail.application.applicantEmail,applicant.email);assert.equal(detail.application.canReview,true);
 assert.equal(detail.documents.length,1);assert.ok(!JSON.stringify(detail).includes(pdf.toString("base64")));assert.ok(!JSON.stringify(detail).includes("storage_reference"));
 ok(await call(path+"/evidence/"+second.doc.id,"GET",undefined,admin.cookie),404);
 ok(await call(path+"/evidence/"+first.doc.id,"GET",undefined,plain.cookie),403);
 const download=await call(path+"/evidence/"+first.doc.id,"GET",undefined,admin.cookie);
 assert.equal(download.status,200);assert.deepEqual(download.bytes,pdf);assert.match(download.headers.get("content-disposition")||"",/^attachment;/);assert.match(download.headers.get("cache-control")||"",/no-store/);
 const notices=ok(await call("/v1/admin/center/notices","GET",undefined,admin.cookie),200);
 assert.ok(notices.notices.some((n:any)=>n.kind==="ownership"&&n.href==="/admin/ownership"));
 const body={revision:current.revision,decision:"approve",reason:"Independently reviewed synthetic evidence",confirmation:first.name,evidenceChecked:true};
 ok(await call(path+"/review","POST",{...body,decision:"activated"},admin.cookie),422);
 ok(await call(path+"/review","POST",{...body,owner:true},admin.cookie),422);
 ok(await call(path+"/review","POST",{...body,evidenceChecked:false},admin.cookie),422);
 ok(await call(path+"/review","POST",{...body,confirmation:"wrong clinic"},admin.cookie),422);
 ok(await call(path+"/review","POST",{...body,revision:current.revision-1},admin.cookie),409);
 ok(await call(path+"/review","POST",body,applicant.cookie),403);
 const correction=ok(await call(path+"/review","POST",{...body,decision:"needs_info",reason:"Please clarify the synthetic license."},admin.cookie),200).application;
 assert.equal(correction.state,"needs_info");
 const visible=ok(await applicantCall(first.path,"GET",undefined,applicant),200);
 assert.equal(visible.reviews[0].reason,"Please clarify the synthetic license.");
 current=await submit(applicant,first,correction.revision);
 const approve={...body,revision:current.revision};
 const race=await Promise.all([call(path+"/review","POST",approve,admin.cookie),call(path+"/review","POST",approve,admin.cookie)]);
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 const approved=ok(await applicantCall(first.path,"GET",undefined,applicant),200);
 assert.equal(approved.application.state,"approved_pending_plan");assert.equal(approved.reviews.length,2);
 const reject={revision:other.revision,decision:"reject",reason:"Synthetic evidence not accepted",confirmation:second.name,evidenceChecked:false};
 assert.equal(ok(await call(otherPath+"/review","POST",reject,admin.cookie),200).application.state,"rejected");
 assert.equal(ok(await applicantCall(second.path,"GET",undefined,deniedApplicant),200).application.state,"rejected");
 const [counts]=await sqlClient`SELECT (SELECT count(*) FROM clinics WHERE owner_user_id IN (${applicant.id},${deniedApplicant.id})) AS clinics,
 (SELECT count(*) FROM clinic_memberships WHERE user_id IN (${applicant.id},${deniedApplicant.id})) AS memberships,
 (SELECT count(*) FROM clinic_owner_activations WHERE application_id IN (${first.draft.id},${second.draft.id})) AS activations,
 (SELECT count(*) FROM audit_events WHERE actor_id=${admin.id} AND action LIKE 'owner_application.review.%') AS reviews,
 (SELECT count(*) FROM audit_events WHERE actor_id=${admin.id} AND action='owner_application.evidence_downloaded') AS downloads`;
 assert.equal(Number(counts.clinics),0);assert.equal(Number(counts.memberships),0);assert.equal(Number(counts.activations),0);assert.equal(Number(counts.reviews),3);assert.equal(Number(counts.downloads),1);
 // Phase39: prove the entire approved-application-to-owner lifecycle on real HTTP and PostgreSQL.
 const catalog={planKey:"business",billingPeriod:"monthly",label:"Synthetic plan",priceAfn:1250,staffLimit:9,branchLimit:2,trialDays:14,graceDays:7};
 const oldPlan=ok(await call("/v1/admin/plans","POST",catalog,admin.cookie),201).plan;
 const plan=ok(await call("/v1/admin/plans","POST",{...catalog,label:"Synthetic activation plan"},admin.cookie),201).plan;
 const pending=ok(await applicantCall(first.path,"GET",undefined,applicant),200);
 assert.ok(pending.plans.some((p:any)=>p.id===plan.id));
 assert.ok(!pending.plans.some((p:any)=>p.id===oldPlan.id));
 assert.ok(!JSON.stringify(pending.plans).includes("priceAfn"));
 const make=(appId:string,revision:number,planId:string)=>({revision,planVersionId:planId,idempotencyKey:appId+":"+planId,accepted:true});
 const activation=make(first.draft.id,pending.application.revision,plan.id);
 const activationPath=first.path+"/activate";
 ok(await applicantCall(activationPath,"POST",activation,plain),404);
 ok(await applicantCall(second.path+"/activate","POST",make(second.draft.id,other.revision+1,plan.id),deniedApplicant),409);
 ok(await applicantCall(activationPath,"POST",{...activation,accepted:false},applicant),422);
 ok(await applicantCall(activationPath,"POST",{...activation,idempotencyKey:"wrong"},applicant),422);
 ok(await applicantCall(activationPath,"POST",{...activation,owner:true},applicant),422);
 ok(await applicantCall(activationPath,"POST",{...activation,revision:activation.revision-1},applicant),409);
 ok(await applicantCall(activationPath,"POST",make(first.draft.id,activation.revision,oldPlan.id),applicant),422);
 const concurrent=await Promise.all([applicantCall(activationPath,"POST",activation,applicant),applicantCall(activationPath,"POST",activation,applicant)]);
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,201]);
 const activated=concurrent.find(r=>r.status===201)!.data.activation;
 assert.equal(activated.clinicId,concurrent.find(r=>r.status===200)!.data.activation.clinicId);
 assert.equal(activated.planVersionId,plan.id);assert.equal(activated.subscriptionStatus,"active");
 assert.ok(Date.parse(activated.periodEndsAt)>Date.now()+29*86400000);
 const replay=ok(await applicantCall(activationPath,"POST",activation,applicant),200);
 assert.equal(replay.replayed,true);assert.equal(replay.activation.periodEndsAt,activated.periodEndsAt);
 ok(await applicantCall(activationPath,"POST",make(first.draft.id,activation.revision,oldPlan.id),applicant),409);
 const state=ok(await applicantCall(first.path,"GET",undefined,applicant),200);
 assert.equal(state.application.state,"activated");assert.equal(state.activation.clinicId,activated.clinicId);
 const ctx=ok(await applicantCall("/v1/team/context","GET",undefined,applicant),200);
 assert.equal(ctx.clinics.length,1);assert.equal(ctx.clinics[0].role,"owner");assert.equal(ctx.clinics[0].clinicianEnabled,false);
 const clinic=ok(await applicantCall("/v1/clinics/"+activated.clinicId,"GET",undefined,applicant),200);
 assert.equal(clinic.clinic.status,"approved");assert.equal(clinic.effectiveStatus,"active");assert.equal(clinic.invoices.length,0);assert.equal(clinic.documents.length,1);
 ok(await applicantCall("/v1/clinics/"+activated.clinicId,"GET",undefined,plain),404);
 ok(await applicantCall("/v1/clinics/"+activated.clinicId+"/subscription/request","POST",{planVersionId:plan.id,evidenceReference:"not-permitted"},applicant),409);
 const [activeCounts]=await sqlClient`SELECT
 (SELECT count(*) FROM clinics WHERE owner_user_id=${applicant.id}) AS clinics,
 (SELECT count(*) FROM clinic_memberships WHERE user_id=${applicant.id}) AS memberships,
 (SELECT count(*) FROM clinic_subscriptions WHERE clinic_id=${activated.clinicId}) AS subscriptions,
 (SELECT count(*) FROM clinic_owner_activations WHERE application_id=${first.draft.id}) AS activations,
 (SELECT count(*) FROM platform_subscription_invoices WHERE clinic_id=${activated.clinicId}) AS invoices,
 (SELECT count(*) FROM audit_events WHERE actor_id=${applicant.id} AND action='owner_application.activated') AS audit`;
 for(const name of ["clinics","memberships","subscriptions","activations","audit"])assert.equal(Number(activeCounts[name]),1,name);
 assert.equal(Number(activeCounts.invoices),0);
 const third=await apply(plain,"Synthetic P39 duplicate "+tag);
 const thirdReq=make(third.draft.id,third.draft.revision,plan.id);
 ok(await applicantCall(third.path+"/activate","POST",thirdReq,plain),409);
 const thirdSubmitted=await submit(plain,third);
 const thirdApproved=ok(await call(root+"/"+third.draft.id+"/review","POST",{revision:thirdSubmitted.revision,decision:"approve",reason:"Synthetic duplicate license check",confirmation:third.name,evidenceChecked:true},admin.cookie),200).application;
 ok(await applicantCall(third.path+"/activate","POST",make(third.draft.id,thirdApproved.revision,plan.id),plain),409);
 const [rollback]=await sqlClient`SELECT (SELECT count(*) FROM clinics WHERE owner_user_id=${plain.id}) AS clinics,
 (SELECT count(*) FROM clinic_memberships WHERE user_id=${plain.id}) AS memberships,
 (SELECT count(*) FROM clinic_owner_activations WHERE application_id=${third.draft.id}) AS activations`;
 assert.equal(Number(rollback.clinics),0);assert.equal(Number(rollback.memberships),0);assert.equal(Number(rollback.activations),0);
 console.log("PH39 ownership activation HTTP suite passed: approval, latest plan, idempotency, concurrent requests, owner scope, no invoices, duplicate license rollback");
 // Revoke an actual admin grant; existing cookie cannot access evidence or queue.
 await sqlClient`UPDATE platform_admins SET revoked_at=now() WHERE user_id=${admin.id}`;
 ok(await call(root,"GET",undefined,admin.cookie),403);
 console.log("PH38 ownership review HTTP suite passed: actual MFA, web-only cookie, private documents, reasons, resubmission, concurrency, rejection, revocation, no grants");
}finally{await sqlClient.end()}
