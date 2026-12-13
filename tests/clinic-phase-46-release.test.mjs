import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
function load(path,dependencies={}){
 const js=ts.transpileModule(read(path),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const mod={exports:{}};
 new Function("module","exports","require",js)(mod,mod.exports,name=>{
  if(!Object.hasOwn(dependencies,name))throw Error("Unexpected import: "+name);
  return dependencies[name];
 });
 return mod.exports;
}
const {getPilotReadiness,protectHealthWrites}=load("apps/api/src/pilot-gate.ts");
const {permitsLegacyClinicFixtures}=load("apps/api/src/legacy-clinic-fixture-policy.ts");
const policy=load("apps/api/src/platform-access.ts",{"@dandanlink/db":{}, "./legacy-clinic-fixture-policy.js":{permitsLegacyClinicFixtures:()=>false}});
const approvals=["LEGAL_PRIVACY","CLINICAL_REVIEW","HOSTING_SECURITY","BACKUP_RESTORE","PENETRATION_TEST","ACCESS_REVIEW","ALERTS","ACCESSIBILITY_RTL","PILOT_ROSTER"].map(s=>"PH19_"+s+"_APPROVED");
const release="PH19_PILOT_RELEASE_ENABLED";
function withEnv(fn){
 const saved={...process.env};
 try{
  process.env.NODE_ENV="production";
  for(const key of [...approvals,release])delete process.env[key];
  fn();
 }finally{
  for(const key of ["NODE_ENV",...approvals,release])if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];
 }
}
function invoke(method,path){
 let status=200,body,passed=false;
 const headers={};
 const res={setHeader:(k,v)=>{headers[k]=v},status:n=>{status=n;return res},json:b=>{body=b;return res}};
 protectHealthWrites({method,path},res,()=>{passed=true});
 return {status,body,passed,headers};
}
test("PH46 production clinical write gate denies every protected route regardless of path casing",()=>withEnv(()=>{
 for(const group of ["registry","appointments","clinical","chart","treatments","billing","expenses","booking","patients","patient-favorites","reviews","portability"]){
  for(const method of ["POST","PUT","PATCH","DELETE"]){
   for(const path of ["/v1/"+group,"/V1/"+group.toUpperCase()+"/synthetic","/v1/"+group.toUpperCase()+"/synthetic"]){
    const result=invoke(method,path);
    assert.equal(result.status,503,path);assert.equal(result.passed,false,path);
    assert.equal(result.body.code,"PILOT_RELEASE_BLOCKED");assert.match(result.headers["Cache-Control"],/no-store/);
   }
  }
  assert.equal(invoke("GET","/V1/"+group.toUpperCase()).passed,true);
 }
 assert.equal(invoke("POST","/v1/owner-applications").passed,true);
 assert.equal(invoke("POST","/v1/staff-activation").passed,true);
 assert.match(read("apps/api/src/server.ts"),/privatePath=req\.path\.toLowerCase\(\)/);
}));
test("PH46 all nine approvals and explicit enable flag are necessary; absent or malformed flags fail closed",()=>withEnv(()=>{
 assert.equal(getPilotReadiness().releaseEnabled,false);
 for(const key of approvals)process.env[key]="true";
 assert.equal(getPilotReadiness().releaseEnabled,false);
 process.env[release]="true";
 for(const key of approvals){
  delete process.env[key];assert.equal(getPilotReadiness().releaseEnabled,false,key);
  assert.equal(invoke("POST","/v1/clinical/synthetic").status,503);
  process.env[key]="TRUE";assert.equal(getPilotReadiness().releaseEnabled,false,key);
  process.env[key]="true";
 }
 assert.equal(getPilotReadiness().releaseEnabled,true);
 assert.equal(invoke("POST","/v1/clinical/synthetic").passed,true);
 process.env[release]="false";assert.equal(getPilotReadiness().releaseEnabled,false);
}));
test("PH46 actual role surface matrix exactly matches approved six-role contract",()=>{
 const contract=JSON.parse(read("docs/CLINIC-PHASE-35-ROLE-CONTRACT.json"));
 assert.deepEqual(Object.keys(policy.roleSurfaces).sort(),contract.roles.map(r=>r.id).sort());
 for(const role of contract.roles)assert.deepEqual([...policy.roleSurfaces[role.id]].sort(),[role.web,role.mobile].filter(Boolean).sort(),role.id);
 const recWeb=new Headers({origin:process.env.CLINIC_WEB_URL||"http://localhost:3001",cookie:"synthetic=1"});
 const recMobile=new Headers({"x-dandanlink-client":"clinic-mobile",authorization:"Bearer synthetic"});
 assert.equal(policy.clinicRoleAllowed("receptionist",recWeb),true);
 assert.equal(policy.clinicRoleAllowed("receptionist",recMobile),false);
 assert.equal(policy.clinicRoleAllowed("cashier",recWeb),false);
 assert.equal(policy.clinicRoleAllowed("manager",recWeb),false);
 assert.equal(policy.workspaceAllowed("admin",recMobile),false);
 assert.equal(policy.workspaceAllowed("clinic",new Headers({"x-dandanlink-client":"patient-mobile"})),false);
 assert.equal(policy.workspaceAllowed("patient",recMobile),false);
 assert.equal(policy.routeWorkspace("/V1/CLINICAL/CLINICS/synthetic"),"clinic");
});
test("PH46 legacy fixture escape hatch cannot enable in production or against remote databases",()=>{
 const local={NODE_ENV:"test",DANDANLINK_LEGACY_FIXTURE_MODE:"true",DATABASE_URL:"postgresql://localhost/dandan_test"};
 assert.equal(permitsLegacyClinicFixtures(local),true);
 for(const patch of [{NODE_ENV:"production"},{NODE_ENV:"development"},{DATABASE_URL:"postgresql://remote.example.org/dandan_test"},{DATABASE_URL:"postgresql://localhost/neondb"},{DANDANLINK_LEGACY_FIXTURE_MODE:"false"}])assert.equal(permitsLegacyClinicFixtures({...local,...patch}),false);
});
