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
 MAIL_TRANSPORT:"mailjet-api",
 MAILJET_API_KEY:"synthetic-public-key",MAILJET_SECRET_KEY:"synthetic-private-key",
 MAILJET_SENDER_EMAIL:"test.sender@gmail.com",
 DEV_SKIP_EMAIL_VERIFICATION:"false",PH19_PILOT_RELEASE_ENABLED:"false"
};
test("Mailjet config: accepts activated sender without owning a domain",()=>{
 assert.deepEqual(issues(base),[]);
 for(const key of ["MAILJET_API_KEY","MAILJET_SECRET_KEY","MAILJET_SENDER_EMAIL"]){
  assert.ok(issues({...base,[key]:""}).some(x=>x.includes(key)),key);
 }
 assert.ok(issues({...base,MAILJET_SENDER_EMAIL:"invalid"}).some(x=>x.includes("MAILJET_SENDER_EMAIL")));
 assert.ok(issues({...base,MAIL_TRANSPORT:"resend-api"}).some(x=>x.includes("MAIL_TRANSPORT")));
 assert.ok(issues({...base,DATABASE_URL:""}).some(x=>x.includes("DATABASE_URL")));
 assert.doesNotMatch(issues({...base,MAILJET_SECRET_KEY:""}).join(" "),/synthetic-private-key/);
});
test("Mailjet v3.1 HTTPS send: mock Basic Auth, single-recipient message and safe errors",()=>{
 const script=[
  'import assert from "node:assert/strict";',
  'import {sendViaMailjetApi,mailjetConfigured} from "./apps/api/src/mailjet-api.ts";',
  'process.env.MAILJET_API_KEY="synthetic-public";',
  'process.env.MAILJET_SECRET_KEY="synthetic-private";',
  'process.env.MAILJET_SENDER_EMAIL="sender@gmail.com";',
  'assert.equal(mailjetConfigured(),true);',
  'let calls=0;',
  'const accepted=async (url,options)=>{',
  ' calls++;',
  ' assert.equal(url,"https://api.mailjet.com/v3.1/send");',
  ' assert.equal(options.method,"POST");',
  ' assert.equal(options.redirect,"error");',
  ' assert.equal(options.headers.Authorization,',
  '  "Basic "+Buffer.from("synthetic-public:synthetic-private").toString("base64"));',
  ' const p=JSON.parse(options.body);',
  ' assert.equal(p.Messages.length,1);',
  ' assert.deepEqual(p.Messages[0].From,{Email:"sender@gmail.com",Name:"DandanLink"});',
  ' assert.deepEqual(p.Messages[0].To,[{Email:"recipient@example.org"}]);',
  ' assert.equal(p.Messages[0].Subject,"Verification");',
  ' assert.equal(p.Messages[0].TextPart,"No medical details");',
  ' assert.equal(p.Messages[0].CustomID,"booking-notification/abc");',
  ' return new Response(JSON.stringify({Messages:[{Status:"success"}]}),{status:200});',
  '};',
  'await sendViaMailjetApi({to:"recipient@example.org",subject:"Verification",',
  ' text:"No medical details",customId:"booking-notification/abc"},accepted);',
  'assert.equal(calls,1);',
  'const bad=async()=>new Response("PRIVATE_RESPONSE",{status:403});',
  'await assert.rejects(()=>sendViaMailjetApi({to:"recipient@example.org",subject:"Verification",text:"No medical details"},bad),',
  ' e=>e.message==="Mailjet email API rejected send (HTTP 403)");',
  'const denied=async()=>new Response(JSON.stringify({Messages:[{Status:"error"}]}),{status:200});',
  'await assert.rejects(()=>sendViaMailjetApi({to:"recipient@example.org",subject:"Verification",text:"No medical details"},denied),',
  ' e=>e.message==="Mailjet email API did not accept message");',
  'await assert.rejects(()=>sendViaMailjetApi({to:"bad",subject:"Verification",text:"No medical details"},accepted),',
  ' e=>e.message==="Invalid transactional email parameters");',
  'console.log("MAILJET_MOCK_PASS");'
 ].join("\n");
 const run=spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",script],{
  cwd:root,encoding:"utf8",timeout:25000,env:{...process.env,NODE_ENV:"test"}
 });
 assert.equal(run.status,0,run.stderr);
 assert.match(run.stdout,/MAILJET_MOCK_PASS/);
 assert.doesNotMatch(run.stderr,/synthetic-private|PRIVATE_RESPONSE/);
});
