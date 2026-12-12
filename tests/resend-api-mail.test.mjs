import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import ts from "typescript";

const root=fileURLToPath(new URL("../",import.meta.url));
const source=readFileSync(new URL("../apps/api/src/production-config.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
}}).outputText;
const mod={exports:{}};
new Function("module","exports","require",compiled)(mod,mod.exports,createRequire(import.meta.url));
const issues=mod.exports.productionConfigurationIssues;
const base={
 NODE_ENV:"production",API_BASE_URL:"https://api.example.org",
 CLINIC_WEB_URL:"https://clinic.example.org",ADMIN_WEB_URL:"https://admin.example.org",
 PATIENT_WEB_URL:"https://patient.example.org",
 BETTER_AUTH_SECRET:"SafeRandomSyntheticOnlyNotForProduction_F4m9Xq8Yj2vW",
 DATABASE_URL:"postgresql://test:test@db.example.org/dandan?sslmode=require",
 MAIL_TRANSPORT:"resend-api",RESEND_API_KEY:"re_synthetic_private_key_only",
 RESEND_FROM_EMAIL:"noreply@dandanlink.example.org",
 DEV_SKIP_EMAIL_VERIFICATION:"false",PH19_PILOT_RELEASE_ENABLED:"false"
};
test("Resend config: OAuth/SMTP/Brevo are not required when HTTPS Resend is selected",()=>{
 assert.deepEqual(issues(base),[]);
 assert.ok(issues({...base,RESEND_API_KEY:""}).some(x=>x.includes("RESEND_API_KEY")));
 assert.ok(issues({...base,RESEND_FROM_EMAIL:"invalid"}).some(x=>x.includes("RESEND_FROM_EMAIL")));
 assert.ok(issues({...base,MAIL_TRANSPORT:"brevo-api"}).some(x=>x.includes("MAIL_TRANSPORT")));
 assert.ok(issues({...base,DATABASE_URL:""}).some(x=>x.includes("DATABASE_URL")));
 assert.doesNotMatch(issues({...base,RESEND_API_KEY:""}).join(" "),/re_synthetic_private_key_only/);
});

test("Resend mock: HTTPS endpoint, Bearer secret, plain text, idempotency, safe errors",()=>{
 const script=[
  'import assert from "node:assert/strict";',
  'import {sendViaResendApi,resendConfigured} from "./apps/api/src/resend-api.ts";',
  'process.env.RESEND_API_KEY="re_synthetic_private_key_never_use";',
  'process.env.RESEND_FROM_EMAIL="noreply@domain.example.org";',
  'assert.equal(resendConfigured(),true);',
  'let sent=0;',
  'const mock=async (url,options)=>{',
  ' sent++;',
  ' assert.equal(url,"https://api.resend.com/emails");',
  ' assert.equal(options.method,"POST");',
  ' assert.equal(options.redirect,"error");',
  ' assert.equal(options.headers.Authorization,"Bearer re_synthetic_private_key_never_use");',
  ' assert.equal(options.headers["Idempotency-Key"],"booking-notification/uuid");',
  ' const payload=JSON.parse(options.body);',
  ' assert.equal(payload.from,"DandanLink <noreply@domain.example.org>");',
  ' assert.deepEqual(payload.to,["recipient@example.org"]);',
  ' assert.equal(payload.subject,"Review");',
  ' assert.equal(payload.text,"No medical data");',
  ' return new Response(JSON.stringify({id:"synthetic-id"}),{status:200});',
  '};',
  'await sendViaResendApi({to:"recipient@example.org",subject:"Review",text:"No medical data",',
  ' idempotencyKey:"booking-notification/uuid"},mock);',
  'assert.equal(sent,1);',
  'const bad=async()=>new Response("PROVIDER_PRIVATE_BODY",{status:403});',
  'await assert.rejects(()=>sendViaResendApi({to:"recipient@example.org",subject:"Review",text:"No medical data"},bad),',
  ' e=>e.message==="Resend email API rejected send (HTTP 403)");',
  'await assert.rejects(()=>sendViaResendApi({to:"bad to",subject:"Review",text:"No medical data"},mock),',
  ' e=>e.message==="Invalid transactional email parameters");',
  'await assert.rejects(()=>sendViaResendApi({to:"recipient@example.org",subject:"Review",text:"No medical data",',
  ' idempotencyKey:"bad newline\\n"},mock),e=>e.message==="Invalid Resend idempotency key");',
  'console.log("RESEND_MOCK_PASS");'
 ].join("\n");
 const run=spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",script],{
  cwd:root,encoding:"utf8",timeout:25000,env:{...process.env,NODE_ENV:"test"}
 });
 assert.equal(run.status,0,run.stderr);
 assert.match(run.stdout,/RESEND_MOCK_PASS/);
 assert.doesNotMatch(run.stderr,/re_synthetic_private_key_never_use|PROVIDER_PRIVATE_BODY/);
});
