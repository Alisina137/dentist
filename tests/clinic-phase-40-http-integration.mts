import assert from "node:assert/strict";
import {randomUUID,createHmac} from "node:crypto";
import {sqlClient} from "../packages/db/src/client.js";
if(process.env.NODE_ENV!=="test"||!process.env.DATABASE_URL?.includes("/dandan_test"))throw Error("Test database required");
const base="http://localhost:4001",root="/v1/admin/owner-applications",appRoot="/v1/owner-applications",adminOrigin="http://localhost:3000",patientOrigin="http://localhost:3002",clinicWebOrigin="http://localhost:3001",tag=randomUUID(),password="Dandan-Phase40-SyntheticPassword!";
type Result={status:number;data:any;headers:Headers;bytes:Buffer;operation:string};
async function call(path:string,method="GET",body?:unknown,cookie="",origin=adminOrigin,bearer="",client=""):Promise<Result>{
 const headers:Record<string,string>={...(origin?{origin}:{}),...(client?{"x-dandanlink-client":client}:{}),...(cookie?{cookie}:{}),...(bearer?{authorization:"Bearer "+bearer}:{}),...(body===undefined?{}:{"content-type":"application/json"})};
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
const applicantCall=(path:string,method:string,body:unknown,who:Awaited<ReturnType<typeof signup>>)=>call(path,method,body,who.cookie,clinicWebOrigin);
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
 // Reproduce the physical Clinic APK applicant transport: no Origin, signed bearer,
 // exact clinic-mobile header, no prior membership, no web cookie. 
 const mobileApplicant=await signup("native-owner-applicant");
 const mobileSigned=await call("/api/auth/sign-in/email","POST",{email:mobileApplicant.email,password},"","","","clinic-mobile");
 ok(mobileSigned,200);const applicantBearer=mobileSigned.headers.get("set-auth-token");assert.ok(applicantBearer);
 // React Native's cookie jar may retain the login cookie. Exercise the actual
 // mixed-credential transport, and prove the signed bearer is authoritative.
 const applicantCookie=cookie(mobileSigned);assert.ok(applicantCookie);
 const nativeApply=(path:string,method="GET",body?:unknown)=>call(path,method,body,applicantCookie,"",applicantBearer,"clinic-mobile");
 ok(await call(appRoot,"POST",{},applicantCookie,"","","clinic-mobile"),401);
 ok(await call(appRoot,"POST",{},applicantCookie,"","not-a-valid-signed-token","clinic-mobile"),401);
 ok(await call(appRoot,"GET",undefined,applicantCookie,"","not-a-valid-signed-token","clinic-mobile"),401);
 ok(await call(appRoot,"POST",{},applicantCookie,"https://untrusted.invalid",applicantBearer,"clinic-mobile"),403);
 ok(await call(appRoot,"POST",{},applicantCookie,clinicWebOrigin,applicantBearer,"clinic-mobile"),403);

 assert.equal(ok(await nativeApply("/api/auth/get-session"),200).user.emailVerified,true);
 assert.equal(ok(await nativeApply("/v1/team/context"),200).clinics.length,0);
 assert.equal(ok(await nativeApply(appRoot),200).applications.length,0);
 const mobileDraft=ok(await nativeApply(appRoot,"POST",{}),201).application;
 assert.equal(mobileDraft.state,"draft");
 const mobilePath=appRoot+"/"+mobileDraft.id;
 // A different valid cookie must not override a valid bearer identity.
 const mixed=ok(await call(mobilePath,"GET",undefined,unrelated.cookie,"",applicantBearer,"clinic-mobile"),200);
 assert.equal(mixed.application.id,mobileDraft.id);
 ok(await call(mobilePath,"GET",undefined,applicantCookie,"",unrelated.bearer,"clinic-mobile"),404);
 const mobileDetails={legalName:"Synthetic mobile applicant",displayName:"Synthetic mobile applicant",clinicType:"office",province:"Kabul",city:"Kabul",district:"",address:"Synthetic address",phone:"0700123456",email:"test@example.invalid",licenseNumber:"SYNTHETIC-MOBILE-"+tag,plannedDentistCount:"2"};
 ok(await nativeApply(mobilePath,"PUT",{revision:mobileDraft.revision,details:{...mobileDetails,country:"ZZ"}},),422);
 ok(await nativeApply(mobilePath,"PUT",{revision:mobileDraft.revision,details:{...mobileDetails,country:"AF",province:"Unknown Province"}},),422);
 const mobileSaved=ok(await nativeApply(mobilePath,"PUT",{revision:mobileDraft.revision,details:{...mobileDetails,country:"AF",city:""}}),200).application;
 assert.equal(mobileSaved.details.country,"AF");assert.equal(mobileSaved.details.city,"");
 const mobileUploaded=ok(await nativeApply(mobilePath+"/evidence","POST",{revision:mobileSaved.revision,fileName:"test.pdf",contentBase64:pdf.toString("base64")}),201).application;
 const mobileSubmitted=ok(await nativeApply(mobilePath+"/submit","POST",{revision:mobileUploaded.revision,attested:true}),200).application;
 assert.equal(mobileSubmitted.state,"submitted");
 assert.equal(ok(await nativeApply(mobilePath),200).application.state,"submitted");
 assert.equal(ok(await nativeApply("/v1/team/context"),200).clinics.length,0);
 const prematurePlan=randomUUID();
 ok(await nativeApply(mobilePath+"/activate","POST",{revision:mobileSubmitted.revision,planVersionId:prematurePlan,idempotencyKey:mobileDraft.id+":"+prematurePlan,accepted:true}),409);
 console.log("Native Clinic applicant regression passed: verified bearer login, empty list, draft, details, evidence, submit and no membership");

 // International intake is retained without opening an Afghanistan-scoped clinic.
 const overseas=await signup("international-applicant");
 const foreignDraft=ok(await applicantCall(appRoot,"POST",{},overseas),201).application;
 const foreignPath=appRoot+"/"+foreignDraft.id;
 const foreignDetails={...mobileDetails,legalName:"Synthetic international",displayName:"Synthetic international",country:"AU",province:"Victoria",city:"",phone:"+61400000000",licenseNumber:"SYNTHETIC-INTL-"+tag};
 const foreignSaved=ok(await applicantCall(foreignPath,"PUT",{revision:foreignDraft.revision,details:foreignDetails},overseas),200).application;
 const foreignUploaded=ok(await applicantCall(foreignPath+"/evidence","POST",{revision:foreignSaved.revision,fileName:"test.pdf",contentBase64:pdf.toString("base64")},overseas),201).application;
 const foreignSubmitted=ok(await applicantCall(foreignPath+"/submit","POST",{revision:foreignUploaded.revision,attested:true},overseas),200).application;
 assert.equal(foreignSubmitted.details.country,"AU");
 ok(await call(root+"/"+foreignDraft.id+"/review","POST",{revision:foreignSubmitted.revision,decision:"approve",reason:"Synthetic international review",confirmation:foreignDetails.displayName,evidenceChecked:true},admin.cookie),409);
 assert.equal(ok(await applicantCall("/v1/team/context","GET",undefined,overseas),200).clinics.length,0);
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
 const provisioning="/v1/team/clinics/"+clinic+"/provisioning";
 ok(await applicantCall(provisioning,"POST",{name:"Pending staff",role:"dentist"},owner),403);
 const setup=await call("/api/auth/two-factor/enable","POST",{password,method:"totp"},owner.cookie,patientOrigin);
 const uri=ok(setup,200).totpURI;assert.ok(uri);
 const factor=await call("/api/auth/two-factor/verify-totp","POST",{code:totp(uri)},cookie(setup)||owner.cookie,patientOrigin);ok(factor,200);
 const challenge=await call("/api/auth/sign-in/email","POST",{email:owner.email,password},"",patientOrigin);ok(challenge,200);
 const signed=await call("/api/auth/two-factor/verify-totp","POST",{code:totp(uri),trustDevice:false},cookie(challenge),patientOrigin);ok(signed,200);
 const token=signed.headers.get("set-auth-token");assert.ok(token);
 const mfaOwner={...owner,cookie:cookie(signed),bearer:token};
 ok(await applicantCall(provisioning,"POST",{name:"Invalid role",role:"owner"},mfaOwner),403);
 ok(await applicantCall(provisioning,"POST",{name:"Not allowed",role:"manager"},mfaOwner),403);
 ok(await applicantCall(provisioning,"POST",{name:"Invalid field",role:"assistant",clinicId:clinic},mfaOwner),422);
 ok(await applicantCall(provisioning,"POST",{name:"No permission",role:"assistant"},reception),403);
 ok(await applicantCall(provisioning,"GET",undefined,unrelated),404);
 const issued=ok(await applicantCall(provisioning,"POST",{name:"Synthetic new staff",role:"assistant"},mfaOwner),201).credential;
 assert.ok(issued.temporaryUsername.startsWith("staff-"));assert.ok(issued.temporaryPassword.length>=20);
 const [stored]=await sqlClient`SELECT c.temporary_password_hash,c.state,c.user_id,m.status,u.email_verified,
 (SELECT count(*) FROM auth_accounts WHERE user_id=c.user_id) AS accounts,(SELECT count(*) FROM auth_sessions WHERE user_id=c.user_id) AS sessions
 FROM clinic_staff_credentials c JOIN clinic_memberships m ON m.id=c.membership_id JOIN auth_users u ON u.id=c.user_id WHERE c.id=${issued.id}`;
 assert.equal(stored.state,"pending");assert.equal(stored.status,"suspended");assert.equal(stored.email_verified,false);assert.equal(Number(stored.accounts),0);assert.equal(Number(stored.sessions),0);
 assert.match(stored.temporary_password_hash,/^scrypt:v1:/);assert.ok(!stored.temporary_password_hash.includes(issued.temporaryPassword));
 const listing=ok(await applicantCall(provisioning,"GET",undefined,mfaOwner),200);assert.ok(listing.credentials.some((x:any)=>x.id===issued.id));
 assert.ok(!JSON.stringify(listing).includes(issued.temporaryPassword));assert.ok(!JSON.stringify(listing).includes(issued.temporaryUsername));assert.ok(!JSON.stringify(listing).includes("scrypt:"));
 ok(await applicantCall("/v1/team/clinics/"+clinic+"/staff/"+issued.membershipId+"/status","POST",{action:"reactivate",reason:"Attempt bypass first login"},mfaOwner),409);
 const rotated=ok(await applicantCall(provisioning+"/"+issued.membershipId+"/reissue","POST",{},mfaOwner),201).credential;
 assert.notEqual(rotated.temporaryPassword,issued.temporaryPassword);assert.notEqual(rotated.temporaryUsername,issued.temporaryUsername);
 const [revoked]=await sqlClient`SELECT state FROM clinic_staff_credentials WHERE id=${issued.id}`;assert.equal(revoked.state,"revoked");
 ok(await applicantCall(provisioning+"/"+issued.membershipId+"/revoke","POST",{},mfaOwner),200);
 const [final]=await sqlClient`SELECT status FROM clinic_memberships WHERE id=${issued.membershipId}`;assert.equal(final.status,"revoked");
 ok(await applicantCall(provisioning+"/"+issued.membershipId+"/reissue","POST",{},mfaOwner),409);
 ok(await applicantCall("/v1/team/clinics/"+clinic+"/invitations","POST",{email:unrelated.email,role:"dentist"},mfaOwner),409);
 const newStaff=ok(await applicantCall(provisioning,"POST",{name:"Activation staff",role:"dentist"},mfaOwner),201).credential;
 const clinicOrigin="http://localhost:3001",activationPath="/v1/staff-activation",newUsername="dentist-"+tag.slice(0,8),newPassword="Synthetic-Phase42-Test!"+tag;
 const body={temporaryUsername:newStaff.temporaryUsername,temporaryPassword:newStaff.temporaryPassword,username:newUsername,password:newPassword};
 const activate=(b:any,origin=clinicOrigin)=>call(activationPath,"POST",b,"",origin);
 ok(await activate(body,patientOrigin),403);
 ok(await activate({...body,role:"owner"}),422);
 ok(await activate({...body,password:newStaff.temporaryPassword}),422);
 ok(await activate({...body,temporaryPassword:"X".repeat(24)}),401);
 ok(await call("/api/auth/sign-up/email","POST",{email:newUsername+"@staff.dandanlink.invalid",name:"Reserved test alias",password:newPassword},"",clinicOrigin),403);
 const activated=await activate(body);ok(activated,200);assert.equal(activated.headers.get("set-auth-token"),null);assert.equal(activated.headers.getSetCookie().length,0);
 ok(await activate(body),401);
 const login=await call("/api/auth/sign-in/email","POST",{email:newUsername+"@staff.dandanlink.invalid",password:newPassword},"",clinicOrigin);ok(login,200);
 const staffBearer=login.headers.get("set-auth-token");assert.ok(staffBearer);
 const staffCtx=ok(await call("/v1/team/context","GET",undefined,"",clinicOrigin,staffBearer),200).clinics;
 assert.equal(staffCtx.length,1);assert.equal(staffCtx[0].clinicId,clinic);assert.equal(staffCtx[0].canonicalRole,"dentist");assert.equal(staffCtx[0].clinicalAuthorized,false);
 ok(await call("/api/auth/sign-in/email","POST",{email:newUsername+"@staff.dandanlink.invalid",password:newPassword},"",patientOrigin),403);
 ok(await call("/v1/owner-applications","POST",{},"",clinicOrigin,staffBearer),403);
 const [activatedRow]=await sqlClient`SELECT c.state,m.status,u.email FROM clinic_staff_credentials c JOIN clinic_memberships m ON m.id=c.membership_id JOIN auth_users u ON u.id=c.user_id WHERE c.id=${newStaff.id}`;
 assert.equal(activatedRow.state,"consumed");assert.equal(activatedRow.status,"active");assert.equal(activatedRow.email,newUsername+"@staff.dandanlink.invalid");
 ok(await applicantCall(provisioning+"/"+newStaff.membershipId+"/reissue","POST",{},mfaOwner),409);
 // PH43 exercises the real production-mode surface policy, not the legacy fixture server.
 const mobile=(path:string,who:typeof owner,client="clinic-mobile")=>call(path,"GET",undefined,"","",who.bearer,client);
 const web=(path:string,who:typeof owner,origin=clinicWebOrigin)=>call(path,"GET",undefined,who.cookie,origin);
 const teamPath="/v1/team/context";
 for(const who of [mfaOwner,dentist,assistant]){
  ok(await web(teamPath,who),200);
  const m=ok(await mobile(teamPath,who),200);assert.ok(m.clinics.some((x:any)=>x.clinicId===clinic));
 }
 ok(await web(teamPath,reception),200);
 ok(await mobile(teamPath,reception),403);
 ok(await call(teamPath,"GET",undefined,"",clinicWebOrigin,reception.bearer),403);
 ok(await call(teamPath,"GET",undefined,reception.cookie,patientOrigin),403);
 ok(await mobile("/v1/team/clinics/"+clinic+"/staff",reception),403);
 ok(await web("/v1/admin/home",admin,adminOrigin),200);
 ok(await mobile("/v1/admin/home",admin),403);
 ok(await call("/v1/admin/plans","GET",undefined,"",adminOrigin,admin.bearer),403);
 ok(await call("/v1/admin/home","GET",undefined,admin.cookie,clinicWebOrigin),403);
 ok(await call("/api/auth/sign-in/email","POST",{email:admin.email,password},"","","","clinic-mobile"),403);
 ok(await call("/api/auth/sign-in/email","POST",{email:reception.email,password},"","","","clinic-mobile"),403);
 ok(await mobile(teamPath,mfaOwner,"patient-mobile"),403);
 ok(await call(teamPath,"GET",undefined,mfaOwner.cookie,patientOrigin),403);
 ok(await call("/v1/owner-applications","GET",undefined,"","",mfaOwner.bearer,"patient-mobile"),403);
 ok(await mobile("/v1/patients/me",mfaOwner,"clinic-mobile"),403);
 const rec=ok(await applicantCall(provisioning,"POST",{name:"Web-only staff",role:"receptionist"},mfaOwner),201).credential;
 const recBody={temporaryUsername:rec.temporaryUsername,temporaryPassword:rec.temporaryPassword,username:"reception-"+tag.slice(0,8),password:newPassword};
 ok(await call(activationPath,"POST",recBody,"","","","clinic-mobile"),403);
 ok(await activate(recBody),200);
 ok(await call("/api/auth/sign-in/email","POST",{email:recBody.username+"@staff.dandanlink.invalid",password:newPassword},"","","","clinic-mobile"),403);
 const recLogin=await call("/api/auth/sign-in/email","POST",{email:recBody.username+"@staff.dandanlink.invalid",password:newPassword},"",clinicWebOrigin);ok(recLogin,200);
 const recToken=recLogin.headers.get("set-auth-token");assert.ok(recToken);
 ok(await call(teamPath,"GET",undefined,cookie(recLogin),clinicWebOrigin),200);
 ok(await call(teamPath,"GET",undefined,"","",recToken,"clinic-mobile"),403);
 ok(await call(teamPath,"GET",undefined,"",clinicWebOrigin,recToken),403);
 ok(await call(teamPath,"GET",undefined,"","",staffBearer,"clinic-mobile"),200);
 ok(await call("/api/auth/get-session","GET",undefined,"","",recToken,"clinic-mobile"),403);
 ok(await call("/api/auth/get-session","GET",undefined,"","",admin.bearer,"clinic-mobile"),403);
 const nativeDentistLogin=await call("/api/auth/sign-in/email","POST",{email:newUsername+"@staff.dandanlink.invalid",password:newPassword},"","","","clinic-mobile");ok(nativeDentistLogin,200);
 const nativeDentistBearer=nativeDentistLogin.headers.get("set-auth-token");assert.ok(nativeDentistBearer);
 ok(await call(teamPath,"GET",undefined,"","",nativeDentistBearer,"clinic-mobile"),200);
 ok(await call("/v1/team/context","GET",undefined,"","",staffBearer,"patient-mobile"),403);
 const patient=await signup("phase43-patient");
 const onboard={preferredName:"Synthetic patient",city:"Kabul",termsAccepted:true,privacyAcknowledged:true,adultAttested:true,termsVersion:"patient-terms-2026-11-14-v1",privacyVersion:"patient-privacy-2026-11-14-v1"};
 ok(await call("/v1/patients/onboard","POST",onboard,patient.cookie,patientOrigin),201);
 assert.equal(ok(await web("/v1/patients/me",patient,patientOrigin),200).registered,true);
 assert.equal(ok(await mobile("/v1/patients/me",patient,"patient-mobile"),200).registered,true);
 ok(await mobile("/v1/patients/me",patient,"clinic-mobile"),403);
 ok(await web("/v1/patients/me",patient,clinicWebOrigin),403);
 ok(await call("/v1/ADMIN/plans","GET",undefined,"",adminOrigin,admin.bearer),403);
 ok(await call("/v1/TEAM/context","GET",undefined,"","",recToken,"clinic-mobile"),403);
 // Phase45 uses synthetic rows only in the isolated test database. Verify two clinics, shared identity, distinct resources, and revocation.
 const otherClinic=randomUUID(),otherOwner=unrelated.id,otherMembership=randomUUID(),assistantOtherMembership=randomUUID();
 await sqlClient`INSERT INTO clinics(id,owner_user_id,legal_name,display_name,clinic_type,province,city,address,phone,email,status)
 VALUES(${otherClinic},${otherOwner},'Synthetic second clinic','Synthetic second clinic','office','Kabul','Kabul','Synthetic address','0700123456','test@example.invalid','approved')`;
 await sqlClient`INSERT INTO clinic_memberships(id,clinic_id,user_id,role,status) VALUES(${otherMembership},${otherClinic},${otherOwner},'owner','active'),(${assistantOtherMembership},${otherClinic},${assistant.id},'assistant','active')`;
 const [assistantMember]=await sqlClient`SELECT id FROM clinic_memberships WHERE clinic_id=${clinic} AND user_id=${assistant.id}`;
 const [verifiedDentist]=await sqlClient`SELECT m.id,d.draft_version FROM clinic_memberships m JOIN clinic_dentist_drafts d ON d.membership_id=m.id WHERE m.id=${newStaff.membershipId}`;
 await sqlClient`INSERT INTO clinic_dentist_credential_cases(membership_id,clinic_id,status,approved_draft_version,valid_until,reviewed_by,reviewed_at) VALUES(${verifiedDentist.id},${clinic},'verified',${verifiedDentist.draft_version},current_date+365,${admin.id},now())`;
 const patientA=randomUUID(),patientB=randomUUID(),patientForeign=randomUUID(),serviceA=randomUUID(),appointmentA=randomUUID();
 for(const [id,cid,name,actor] of [[patientA,clinic,"Synthetic assigned",owner.id],[patientB,clinic,"Synthetic unassigned",owner.id],[patientForeign,otherClinic,"Synthetic foreign",otherOwner]]){
  await sqlClient`INSERT INTO clinic_patients(id,clinic_id,patient_number,preferred_name,normalized_name,created_by,updated_by) VALUES(${id},${cid},${id},${name},${name.toLowerCase()},${actor},${actor})`;
  await sqlClient`INSERT INTO clinic_patient_intakes(patient_id,clinic_id) VALUES(${id},${cid})`;
 }
 await sqlClient`INSERT INTO clinic_services(id,clinic_id,name,category,duration_minutes,base_price_afn,created_by,updated_by) VALUES(${serviceA},${clinic},'Synthetic appointment','General',30,100,${owner.id},${owner.id})`;
 await sqlClient`INSERT INTO clinic_appointments(id,clinic_id,patient_id,service_id,provider_membership_id,service_version,service_name,service_category,service_price_afn,service_duration_minutes,preparation_minutes,start_at,end_at,status,source,created_by,updated_by)
 VALUES(${appointmentA},${clinic},${patientA},${serviceA},${verifiedDentist.id},1,'Synthetic appointment','General',100,30,0,now(),now()+interval '30 minutes','arrived','staff',${owner.id},${owner.id})`;
 const appointmentPath="/v1/appointments/clinics/"+clinic+"/appointments/"+appointmentA,taskPath=appointmentPath+"/assistant-tasks";
 const registryRoot="/v1/registry/clinics/"+clinic+"/patients/",clinicalRoot="/v1/clinical/clinics/"+clinic+"/patients/";
 const docCall=(path:string,method="GET",body?:unknown)=>call(path,method,body,"","",nativeDentistBearer,"clinic-mobile");
 const assistantCall=(path:string,method="GET",body?:unknown)=>call(path,method,body,"","",assistant.bearer,"clinic-mobile");
 ok(await docCall(registryRoot+patientA+"/intake"),200);
 ok(await docCall(registryRoot+patientB+"/intake"),403);
 ok(await docCall(registryRoot+patientForeign+"/intake"),404);
 ok(await docCall(clinicalRoot+patientB+"/encounters","POST",{reason:"Unassigned synthetic visit"}),403);
 ok(await applicantCall(registryRoot+patientForeign,"GET",undefined,mfaOwner),404);
 ok(await assistantCall(appointmentPath),403);
 ok(await assistantCall(clinicalRoot+patientA+"/encounters","POST",{reason:"Synthetic unassigned assistant draft",appointmentId:appointmentA}),403);
 ok(await applicantCall(taskPath+"/"+assistantOtherMembership,"PUT",{assigned:true},mfaOwner),404);
 ok(await assistantCall(taskPath+"/"+assistantMember.id,"PUT",{assigned:true}),403);
 ok(await applicantCall(taskPath+"/"+assistantMember.id,"PUT",{assigned:true},mfaOwner),200);
 ok(await assistantCall(appointmentPath),200);
 const detail=ok(await assistantCall(clinicalRoot+patientA+"/encounters"),200);assert.equal(detail.encounters.length,0);
 ok(await assistantCall(clinicalRoot+patientB+"/encounters"),403);
 const draft=ok(await assistantCall(clinicalRoot+patientA+"/encounters","POST",{reason:"Synthetic assigned draft",appointmentId:appointmentA}),201);
 ok(await assistantCall(clinicalRoot+patientA+"/encounters/"+draft.id),200);
 ok(await assistantCall(clinicalRoot+patientA+"/encounters/"+draft.id+"/sign","POST",{confirmation:"SIGN",revision:1}),403);
 ok(await applicantCall(taskPath+"/"+assistantMember.id,"PUT",{assigned:false},mfaOwner),200);
 ok(await assistantCall(appointmentPath),403);
 ok(await assistantCall(clinicalRoot+patientA+"/encounters/"+draft.id),403);
 ok(await docCall(clinicalRoot+patientA+"/encounters/"+draft.id),200);
 ok(await assistantCall("/v1/appointments/clinics/"+otherClinic+"/appointments/"+appointmentA),404);
 await assert.rejects(sqlClient`INSERT INTO clinic_assistant_tasks(appointment_id,clinic_id,assistant_membership_id,assigned_by) VALUES(${appointmentA},${clinic},${assistantOtherMembership},${owner.id})`,(e:any)=>e.code==="23503");
 const linkId=randomUUID();
 await sqlClient`INSERT INTO patient_record_link_requests(id,clinic_id,user_id,supplied_patient_number,patient_id,state,consent_at,verified_by,verification_method,decided_at) VALUES(${linkId},${clinic},${patient.id},${patientA},${patientA},'approved',now(),${owner.id},'in_person_document',now())`;
 const releaseRoot="/v1/booking/clinics/"+clinic+"/record-links/"+linkId;
 ok(await applicantCall(releaseRoot+"/releases","POST",{kind:"signed_encounter_summary",resourceId:draft.id,patientApproved:true},mfaOwner),403);
 ok(await applicantCall(releaseRoot+"/releasable","GET",undefined,dentist),403);
 assert.deepEqual(ok(await applicantCall(releaseRoot+"/releasable","GET",undefined,mfaOwner),200).summaries,[]);
 console.log("PH45 resource isolation suite passed: two tenants, scoped clinical intake, explicit assistant tasks, revocation, cross-tenant database rejection");
 console.log("PH43 platform access suite passed: admin/receptionist web only, owner/dentist/assistant web and mobile, cross-workspace denial and first-login restrictions");
 console.log("PH42 first-login exchange passed: reserved alias, wrong credentials, atomic activation, replay denial, permanent login, tenant and clinical authorization");
 console.log("PH41 staff provisioning HTTP suite passed: owner MFA, hashed temporary credentials, suspended membership, rotation, revocation and bypass denial");
 console.log("PH40 strict role HTTP suite passed: six-role canonical grants, legacy denial, unverified clinician denial, owner membership, tenant isolation, support retirement");
}finally{await sqlClient.end()}
