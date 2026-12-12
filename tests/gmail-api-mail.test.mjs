import test from "node:test";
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
const wrapper={exports:{}};
new Function("module","exports","require",compiled)(wrapper,wrapper.exports,createRequire(import.meta.url));
const issues=wrapper.exports.productionConfigurationIssues;
const base={
 NODE_ENV:"production",
 API_BASE_URL:"https://api.example.org",
 CLINIC_WEB_URL:"https://clinic.example.org",
 ADMIN_WEB_URL:"https://admin.example.org",
 PATIENT_WEB_URL:"https://patient.example.org",
 BETTER_AUTH_SECRET:"SecureSyntheticOnlyNeverProduction_Rk3Zx7Lp94UvT8",
 DATABASE_URL:"postgresql://fake:fake@db.example.org/demo?sslmode=require",
 MAIL_TRANSPORT:"gmail-api",
 GMAIL_FROM:"review@example.org",
 GMAIL_OAUTH_CLIENT_ID:"synthetic-client-id",
 GMAIL_OAUTH_CLIENT_SECRET:"synthetic-client-secret",
 GMAIL_OAUTH_REFRESH_TOKEN:"synthetic-refresh-token",
 DEV_SKIP_EMAIL_VERIFICATION:"false",
 PH19_PILOT_RELEASE_ENABLED:"false"
};
test("Gmail API: production config accepts OAuth without SMTP credentials",()=>{
 assert.deepEqual(issues(base),[]);
 for(const key of ["GMAIL_FROM","GMAIL_OAUTH_CLIENT_ID","GMAIL_OAUTH_CLIENT_SECRET","GMAIL_OAUTH_REFRESH_TOKEN"]){
  const result=issues({...base,[key]:""});
  assert.ok(result.some(s=>s.includes(key)),key);
  assert.ok(!result.join(" ").includes(base.GMAIL_OAUTH_REFRESH_TOKEN),"no secrets leaked");
 }
 assert.ok(issues({...base,MAIL_TRANSPORT:"unknown"}).some(x=>x.includes("MAIL_TRANSPORT")));
 assert.ok(issues({...base,GMAIL_FROM:"invalid sender"}).some(x=>x.includes("GMAIL_FROM")));
 assert.ok(issues({...base,DATABASE_URL:""}).some(x=>x.includes("DATABASE_URL")));
});
const script=[
 'import assert from "node:assert/strict";',
 'import {sendViaGmailApi} from "./apps/api/src/gmail-api.ts";',
 'process.env.GMAIL_FROM="review@example.org";',
 'process.env.GMAIL_OAUTH_CLIENT_ID="fake-client";',
 'process.env.GMAIL_OAUTH_CLIENT_SECRET="fake-secret";',
 'process.env.GMAIL_OAUTH_REFRESH_TOKEN="fake-refresh-token";',
 'const calls=[];',
 'const fakeFetch=async(url,init)=>{',
 ' calls.push({url,init});',
 ' if(calls.length===1)return new Response(JSON.stringify({access_token:"synthetic-access-token"}),{status:200});',
 ' return new Response(JSON.stringify({id:"synthetic-message-id"}),{status:200});',
 '};',
 'await sendViaGmailApi({to:"recipient@example.org",subject:"Review",text:"This is synthetic only"},fakeFetch);',
 'assert.equal(calls.length,2);',
 'assert.equal(calls[0].url,"https://oauth2.googleapis.com/token");',
 'assert.equal(calls[1].url,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send");',
 'assert.equal(calls[1].init.headers.Authorization,"Bearer synthetic-access-token");',
 'const tokenRequest=new URLSearchParams(calls[0].init.body);',
 'assert.equal(tokenRequest.get("grant_type"),"refresh_token");',
 'const mime=Buffer.from(JSON.parse(calls[1].init.body).raw,"base64url").toString("utf8");',
 'assert.match(mime,/recipient@example.org/);',
 'assert.match(mime,/This is synthetic only/);',
 'const failed=async()=>new Response("private provider details",{status:401});',
 'await assert.rejects(()=>sendViaGmailApi({to:"recipient@example.org",subject:"Failure",text:"Synthetic"},failed),',
 ' err=>err.message==="Gmail OAuth token refresh failed");',
 'console.log("GMAIL_API_HTTPS_MOCK_PASS");'
].join("\n");
test("Gmail API: OAuth refresh, MIME HTTPS send and redacted failure are mocked",()=>{
 const r=spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",script],{
  cwd:root,encoding:"utf8",timeout:20000,
  env:{...process.env,NODE_ENV:"test"}
 });
 assert.equal(r.status,0,r.stderr);
 assert.match(r.stdout,/GMAIL_API_HTTPS_MOCK_PASS/);
 assert.ok(!r.stderr.includes("fake-refresh-token"));
});
