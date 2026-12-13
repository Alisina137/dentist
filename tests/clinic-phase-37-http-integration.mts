import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {sqlClient} from "../packages/db/src/client.js";
if(process.env.NODE_ENV!=="test"||!process.env.DATABASE_URL?.includes("/dandan_test"))throw Error("Test database required");
const base="http://localhost:4000",root="/v1/owner-applications",tag=randomUUID(),a=tag+"a",b=tag+"b",u=tag+"u",admin=tag+"admin";
const session=async(id:string,verified:boolean)=>{
 const token=randomUUID()+randomUUID();
 await sqlClient`INSERT INTO auth_users(id,name,email,email_verified) VALUES(${id},'Synthetic',${id+'@example.invalid'},${verified})`;
 await sqlClient`INSERT INTO auth_sessions(id,user_id,token,expires_at) VALUES(${randomUUID()},${id},${token},now()+interval '1 hour')`;
 return token;
};
const call=async(path:string,method="GET",payload?:unknown,token?:string,origin="http://localhost:3002")=>{
 const r=await fetch(base+path,{method,headers:{origin,...(token?{authorization:"Bearer "+token}:{}),...(payload===undefined?{}:{"content-type":"application/json"})},body:payload===undefined?undefined:JSON.stringify(payload)});
 return {status:r.status,data:await r.json()};
};
function expect(r:{status:number;data:any},status:number){assert.equal(r.status,status,JSON.stringify(r.data));return r.data}
try{
 const [ta,tb,tu,tadmin]=await Promise.all([session(a,true),session(b,true),session(u,false),session(admin,true)]);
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
