import assert from "node:assert/strict";
import {randomUUID,createHmac} from "node:crypto";
import {sqlClient} from "../packages/db/src/client.js";
if(process.env.NODE_ENV!=="test"||!process.env.DATABASE_URL?.includes("/dandan_test"))throw Error("Test database required");
const base="http://localhost:4001",root="/v1/admin/owner-applications",appRoot="/v1/owner-applications",adminOrigin="http://localhost:3000",patientOrigin="http://localhost:3002",tag=randomUUID(),password="Dandan-Phase40-SyntheticPassword!";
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
 const owner=await signup("owner"),dentist=await signup("dentist"),reception=await signup("receptionist"),assistant=await signup("assistant"),manager=await signup("manager"),cashier=await signup("cashier"),support=await signup("support"),unrelated=await signup("unrelated");
 const admin=await enroll(await signup("admin"));
 const app=await apply(owner,"Synthetic P40 "+tag),submitted=await submit(owner,app);
 const approved=ok(await call(root+"/"+app.draft.id+"/review","POST",{revision:submitted.revision,decision:"approve",reason:"Synthetic role policy verification",confirmation:app.name,evidenceChecked:true},admin.cookie),200).application;
 const catalog={planKey:"business",billingPeriod:"monthly",label:"Synthetic Phase40 plan",priceAfn:1250,staffLimit:20,branchLimit:2,trialDays:0,graceDays:7};
 const plan=ok(await call("/v1/admin/plans","POST",catalog,admin.cookie),201).plan;
 const active=ok(await applicantCall(app.path+"/activate","POST",{revision:approved.revision,planVersionId:plan.id,idempotencyKey:app.draft.id+":"+plan.id,accepted:true},owner),201).activation;
 const clinic=active.clinicId;
 // Insert legacy historical membership fixtures directly; the new runtime must never grant these roles.
 for(const [person,role] of [[dentist,"dentist"],[reception,"receptionist"],[assistant,"assistant"],[manager,"manager"],[cashier,"cashier"]] as const){
  await sqlClient`INSERT INTO clinic_memberships(id,clinic_id,user_id,role,status,clinician_enabled) VALUES(${randomUUID()},${clinic},${person.id},${role},'active',${role==="dentist"})`;
 }
 await sqlClient`INSERT INTO platform_support_agents(user_id,granted_by) VALUES(${support.id},${admin.id})`;
 const ctx=async(who:typeof owner)=>ok(await applicantCall("/v1/team/context","GET",undefined,who),200).clinics;
 const own=(await ctx(owner))[0];assert.equal(own.canonicalRole,"clinic_owner");assert.equal(own.clinicalAuthorized,false);
 const doc=(await ctx(dentist))[0];assert.equal(doc.canonicalRole,"dentist");assert.equal(doc.clinicalAuthorized,false);
 assert.equal((await ctx(reception))[0].canonicalRole,"receptionist");assert.equal((await ctx(assistant))[0].canonicalRole,"dental_assistant");
 for(const who of [manager,cashier,unrelated])assert.equal((await ctx(who)).length,0);
 for(const who of [manager,cashier])ok(await applicantCall("/v1/team/clinics/"+clinic+"/team","GET",undefined,who),403);
 ok(await applicantCall("/v1/team/clinics/"+clinic+"/team","GET",undefined,unrelated),404);
 ok(await applicantCall("/v1/team/context","GET",undefined,admin),403);
 ok(await applicantCall("/v1/team/context","GET",undefined,support),403);
 ok(await applicantCall("/v1/clinics","GET",undefined,admin),403);
 ok(await applicantCall("/v1/clinics","GET",undefined,support),403);
 ok(await call("/v1/support/admin/agents","POST",{email:unrelated.email},admin.cookie),409);
 ok(await applicantCall("/v1/team/clinics/"+clinic+"/team","GET",undefined,reception),403);
 ok(await applicantCall("/v1/team/clinics/"+clinic+"/team","GET",undefined,owner),200);
 const [member]=await sqlClient`SELECT id FROM clinic_memberships WHERE clinic_id=${clinic} AND user_id=${owner.id}`;
 await sqlClient`UPDATE clinic_memberships SET status='suspended' WHERE id=${member.id}`;
 ok(await applicantCall("/v1/clinics/"+clinic,"GET",undefined,owner),403);
 assert.equal((await ctx(owner)).length,0);
 await sqlClient`UPDATE clinic_memberships SET status='active' WHERE id=${member.id}`;
 console.log("PH40 strict role HTTP suite passed: six-role canonical grants, legacy denial, unverified clinician denial, owner membership, tenant isolation, support retirement");
}finally{await sqlClient.end()}
