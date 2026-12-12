import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import ts from "typescript";

const root=fileURLToPath(new URL("../",import.meta.url));
const configSource=readFileSync(new URL("../apps/api/src/production-config.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(configSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,
 module:ts.ModuleKind.CommonJS}}).outputText;
const mod={exports:{}};
new Function("module","exports","require",compiled)(mod,mod.exports,createRequire(import.meta.url));
const issues=mod.exports.productionConfigurationIssues;
const base={
 NODE_ENV:"production",API_BASE_URL:"https://api.example.org",
 CLINIC_WEB_URL:"https://clinic.example.org",ADMIN_WEB_URL:"https://admin.example.org",
 PATIENT_WEB_URL:"https://patient.example.org",
 BETTER_AUTH_SECRET:"SafeRandomSyntheticOnlyNotForProduction_F4m9Xq8Yj2vW",
 DATABASE_URL:"postgresql://test:test@db.example.org/dandan?sslmode=require",
 MAIL_TRANSPORT:"brevo-api",BREVO_API_KEY:"fake_test_only_private_key",
 BREVO_SENDER_EMAIL:"verified@example.org",
 DEV_SKIP_EMAIL_VERIFICATION:"false",PH19_PILOT_RELEASE_ENABLED:"false"
};
test("Brevo configuration: production accepts HTTPS API without SMTP or Gmail secrets",()=>{
 assert.deepEqual(issues(base),[]);
 assert.ok(issues({...base,BREVO_API_KEY:""}).some(x=>x.includes("BREVO_API_KEY")));
 assert.ok(issues({...base,BREVO_SENDER_EMAIL:"wrong"}).some(x=>x.includes("BREVO_SENDER_EMAIL")));
 assert.ok(issues({...base,MAIL_TRANSPORT:"gmail-api"}).some(x=>x.includes("MAIL_TRANSPORT")));
 assert.ok(issues({...base,DATABASE_URL:""}).some(x=>x.includes("DATABASE_URL")));
 assert.ok(!issues({...base,BREVO_API_KEY:""}).join(" ").includes(base.BREVO_API_KEY));
});
test("Brevo HTTP send: mock 201, fixed HTTPS endpoint, header and redacted failures",()=>{
 const script=[
  'import assert from "node:assert/strict";',
  'import {sendViaBrevoApi,brevoConfigured} from "./apps/api/src/brevo-api.ts";',
  'process.env.BREVO_API_KEY="synthetic-api-key-please-never-use";',
  'process.env.BREVO_SENDER_EMAIL="sender@example.org";',
  'assert.equal(brevoConfigured(),true);',
  'let calls=0;',
  'const mock=async (url,opts)=>{',
  ' calls++;',
  ' assert.equal(url,"https://api.brevo.com/v3/smtp/email");',
  ' assert.equal(opts.method,"POST");',
  ' assert.equal(opts.headers["api-key"],process.env.BREVO_API_KEY);',
  ' assert.equal(opts.redirect,"error");',
  ' const req=JSON.parse(opts.body);',
  ' assert.deepEqual(req.sender,{name:"DandanLink",email:"sender@example.org"});',
  ' assert.deepEqual(req.to,[{email:"receiver@example.org"}]);',
  ' assert.equal(req.textContent,"Verification without PHI");',
  ' return new Response(JSON.stringify({messageId:"synthetic-id"}),{status:201});',
  '};',
  'await sendViaBrevoApi({to:"receiver@example.org",subject:"Verify",text:"Verification without PHI"},mock);',
  'assert.equal(calls,1);',
  'const fail=async ()=>new Response(JSON.stringify({message:"PRIVATE_BREVO_DETAIL"}),{status:401});',
  'await assert.rejects(()=>sendViaBrevoApi({to:"receiver@example.org",subject:"Verify",text:"Verification without PHI"},fail),',
  ' e=>e.message==="Brevo transactional email API rejected send (HTTP 401)");',
  'await assert.rejects(()=>sendViaBrevoApi({to:"bad email",subject:"Verify",text:"Verification without PHI"},mock),',
  ' e=>e.message==="Invalid transactional email parameters");',
  'console.log("BREVO_MOCK_PASS");'
 ].join("\n");
 const result=spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",script],{
  cwd:root,encoding:"utf8",timeout:25000,env:{...process.env,NODE_ENV:"test"}
 });
 assert.equal(result.status,0,result.stderr);
 assert.match(result.stdout,/BREVO_MOCK_PASS/);
 assert.doesNotMatch(result.stderr,/synthetic-api-key-please-never-use|PRIVATE_BREVO_DETAIL/);
});
