import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {sqlClient} from "../packages/db/src/client.js";
if(process.env.NODE_ENV!=="test"||!process.env.DATABASE_URL?.includes("/dandan_test"))throw Error("Test database required");
const base="http://localhost:4000",root="/v1/owner-applications",tag=randomUUID();
const password="Dandan-Phase37-SyntheticPassword!";
const session=async(label:string,verified:boolean)=>{
 const email=tag+"-"+label+"@example.invalid";
 const headers={origin:"http://localhost:3002","content-type":"application/json"};
 const signup=await fetch(base+"/api/auth/sign-up/email",{method:"POST",headers,body:JSON.stringify({name:"Synthetic "+label,email,password,callbackURL:"http://localhost:3002/verify"})});
 assert.ok([200,201].includes(signup.status),"Synthetic signup failed");
 const [row]=await sqlClient`UPDATE auth_users SET email_verified=true WHERE email=${email} RETURNING id`;
 assert.ok(row);
 const signed=await fetch(base+"/api/auth/sign-in/email",{method:"POST",headers,body:JSON.stringify({email,password})});
 assert.equal(signed.status,200);
 const token=signed.headers.get("set-auth-token");assert.ok(token,"Signed bearer token required");
 if(!verified)await sqlClient`UPDATE auth_users SET email_verified=false WHERE id=${row.id}`;
 return {id:String(row.id),token};
};
const call=async(path:string,method="GET",payload?:unknown,token?:string,origin="http://localhost:3002")=>{
 const r=await fetch(base+path,{method,headers:{origin,...(token?{authorization:"Bearer "+token}:{}),...(payload===undefined?{}:{"content-type":"application/json"})},body:payload===undefined?undefined:JSON.stringify(payload)});
 return {status:r.status,data:await r.json(),operation:method+' '+path.replace(/\/[a-f0-9-]{36}(?=\/|$)/ig,'/:id')};
};
function expect(r:{status:number;data:any;operation:string},status:number){assert.equal(r.status,status,r.operation+': '+JSON.stringify(r.data));return r.data}
try{
 const aa=await session("applicant",true),bb=await session("other",true),uu=await session("unverified",false),ad=await session("admin",true);
 const a=aa.id,admin=ad.id,ta=aa.token,tb=bb.token,tu=uu.token,tadmin=ad.token;
 await sqlClient`INSERT INTO platform_admins(user_id) VALUES(${admin})`;
 expect(await call(root),401);
 expect(await call(root,"GET",undefined,tu),403);
 expect(await call(root,"GET",undefined,tadmin),403);
 expect(await call(root,"POST",{},ta,"https://untrusted.invalid"),403);
 expect(await call(root,"POST",{state:"activated"},ta),422);
 const created=expect(await call(root,"POST",{},ta),201).application;
 const path=root+"/"+created.id;
 expect(await call(root,"POST",{},ta),409);
 assert.equal(expect(await call(root,"GET",undefined,tb),200).applications.length,0);
 expect(await call(path,"GET",undefined,tb),404);
 expect(await call(path,"PUT",{revision:1,details:{}},tb),404);
 expect(await call(path+"/submit","POST",{revision:1,attested:true},ta),422);
 const details={legalName:"Synthetic clinic",displayName:"Synthetic",clinicType:"office",province:"Kabul",city:"Kabul",district:"",address:"Synthetic address",phone:"0700123456",email:"test@example.invalid",licenseNumber:"SYNTHETIC",plannedDentistCount:"2"};
 const saved=expect(await call(path,"PUT",{revision:1,details},ta),200).application;
 expect(await call(path,"PUT",{revision:1,details},ta),409);
 expect(await call(path+"/submit","POST",{revision:saved.revision,attested:true},ta),422);
 const contentBase64=Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
 expect(await call(path+"/evidence","POST",{revision:saved.revision,fileName:"fake.pdf",contentBase64:Buffer.from("not a pdf").toString("base64")},ta),415);
 const uploaded=expect(await call(path+"/evidence","POST",{revision:saved.revision,fileName:"test.pdf",contentBase64},ta),201).application;
 const read=expect(await call(path,"GET",undefined,ta),200);
 assert.equal(read.documents.length,1);assert.ok(!JSON.stringify(read).includes(contentBase64));assert.ok(!JSON.stringify(read).includes("storage_reference"));
 const submitted=expect(await call(path+"/submit","POST",{revision:uploaded.revision,attested:true},ta),200).application;
 assert.equal(submitted.state,"submitted");
 expect(await call(path,"PUT",{revision:submitted.revision,details},ta),409);
 expect(await call(path+"/submit","POST",{revision:submitted.revision,attested:true},ta),409);
 assert.equal(Number((await sqlClient`SELECT count(*) AS n FROM clinic_memberships WHERE user_id=${a}`)[0].n),0);
 assert.equal(Number((await sqlClient`SELECT count(*) AS n FROM clinics WHERE owner_user_id=${a}`)[0].n),0);
 assert.equal(expect(await call("/v1/team/context","GET",undefined,ta),200).clinics.length,0);
 await sqlClient.begin(async tx=>{
  await tx`INSERT INTO clinic_owner_application_reviews(id,application_id,application_revision,reviewer_user_id,decision,reason) VALUES(${randomUUID()},${created.id},${submitted.revision},${admin},'needs_info','Synthetic correction requested')`;
  await tx`UPDATE clinic_owner_applications SET state='needs_info',revision=revision+1 WHERE id=${created.id}`;
 });
 const correction=expect(await call(path,"GET",undefined,ta),200);
 assert.equal(correction.reviews[0].reason,"Synthetic correction requested");
 const resubmitted=expect(await call(path+"/submit","POST",{revision:correction.application.revision,attested:true},ta),200);
 assert.equal(resubmitted.application.state,"submitted");
 console.log("Phase37 owner application HTTP security and lifecycle passed");
}finally{await sqlClient.end()}
