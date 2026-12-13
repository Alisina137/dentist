import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sqlClient } from "../packages/db/src/client.js";
if(process.env.NODE_ENV!=="test") throw new Error("Phase36 integration is test-only");
const tag=randomUUID(), u=tag+"u", a=tag+"a", other=tag+"o", deniedUser=tag+"du", app=tag+"app", rejected=tag+"r", plan=tag+"plan", c=tag+"c", m=tag+"m", s=tag+"s";
const rollback = new Error("phase36 synthetic transaction rollback");
try {
 await sqlClient.begin(async tx=>{
   const fail=async(statement: string,params: string[])=>{
     await assert.rejects(tx.savepoint(async sp=>{await sp.unsafe(statement,params);}));
   };
   await tx`insert into auth_users(id,name,email,email_verified) values (${u},'Synthetic owner',${u+'@example.invalid'},true),(${a},'Synthetic reviewer',${a+'@example.invalid'},true),(${other},'Unverified',${other+'@example.invalid'},false),(${deniedUser},'Rejected applicant',${deniedUser+'@example.invalid'},true)`;
   await tx`insert into platform_admins(user_id) values(${a})`;
   await fail("insert into clinic_owner_applications(id,applicant_user_id,state,attested_at,submitted_at) values($1,$2,'approved_pending_plan',now(),now())",[tag+"illegal",u]);
   await tx`insert into clinic_owner_applications(id,applicant_user_id) values(${app},${u}),(${rejected},${deniedUser}),(${tag+'unverified'},${other})`;
   await fail("update clinic_owner_applications set state='submitted',revision=2,attested_at=now(),submitted_at=now() where id=$1",[tag+"unverified"]);
   await tx`update clinic_owner_applications set state='submitted',revision=2,attested_at=now(),submitted_at=now() where id in (${app},${rejected})`;
   await fail("update clinic_owner_applications set state='approved_pending_plan',revision=3 where id=$1",[app]);
   await fail("insert into clinic_owner_application_reviews(id,application_id,application_revision,reviewer_user_id,decision,reason) values($1,$2,2,$3,'approve','invalid')",[tag+"bad",app,other]);
   await tx`insert into clinic_owner_application_reviews(id,application_id,application_revision,reviewer_user_id,decision,reason) values(${tag+'review'},${app},2,${a},'approve','Synthetic review'),(${tag+'deny'},${rejected},2,${a},'reject','Synthetic denial')`;
   await tx`update clinic_owner_applications set state='approved_pending_plan',revision=3 where id=${app}`;
   await tx`update clinic_owner_applications set state='rejected',revision=3 where id=${rejected}`;
   await fail("update clinic_owner_applications set state='approved_pending_plan',revision=4 where id=$1",[rejected]);
   await fail("update clinic_owner_application_reviews set reason='changed' where id=$1",[tag+"review"]);
   await tx`insert into platform_plan_versions(id,plan_key,version,label,billing_period,price_afn,staff_limit) values(${plan},'starter',2147483647,'Synthetic plan','annual',1,3)`;
   await tx`insert into clinics(id,owner_user_id,legal_name,display_name,clinic_type,province,city,address,phone,email,status,selected_plan_id) values(${c},${u},'Synthetic','Synthetic','solo','Kabul','Kabul','test','0000000000','test@example.invalid','approved',${plan})`;
   await tx`insert into clinic_memberships(id,clinic_id,user_id,role) values(${m},${c},${u},'owner')`;
   await tx`insert into clinic_subscriptions(id,clinic_id,plan_version_id,status,current_period_ends_at) values(${s},${c},${plan},'active',now()+interval '1 year')`;
   const activation="insert into clinic_owner_activations(application_id,applicant_user_id,clinic_id,membership_id,subscription_id,initial_plan_version_id,idempotency_key) values($1,$2,$3,$4,$5,$6,$7)";
   await fail(activation,[rejected,deniedUser,c,m,s,plan,tag+"deny-key"]);
   await tx.unsafe(activation,[app,u,c,m,s,plan,tag+"key"]);
   await tx`update clinic_owner_applications set state='activated',revision=4 where id=${app}`;
   await tx.unsafe("SET CONSTRAINTS phase36_activation_complete IMMEDIATE");
   await fail(activation,[app,u,c,m,s,plan,tag+"repeat"]);
   assert.equal(Number((await tx`select count(*) as n from platform_subscription_invoices where clinic_id=${c}`)[0].n),0);
   const staff=tag+"staff";
   await tx`insert into clinic_memberships(id,clinic_id,user_id,role,status) values(${staff},${c},${other},'receptionist','suspended')`;
   const credentials="insert into clinic_staff_credentials(id,clinic_id,user_id,membership_id,issued_by_user_id,temporary_username,temporary_password_hash,expires_at) values($1,$2,$3,$4,$5,$6,'synthetic-hash',now()+interval '1 hour')";
   await fail(credentials,[tag+"wrong",c,u,staff,u,tag+"wrong"]);
   await tx.unsafe(credentials,[tag+"credential",c,other,staff,u,tag+"username"]);
   await fail(credentials,[tag+"duplicate",c,other,staff,u,tag+"duplicate"]);
   await fail("update clinic_staff_credentials set state='consumed' where id=$1",[tag+"credential"]);
   await tx`update clinic_staff_credentials set state='consumed',consumed_at=now() where id=${tag+'credential'}`;
   await fail("update clinic_staff_credentials set state='pending',consumed_at=null where id=$1",[tag+"credential"]);
   throw rollback;
 });
} catch(e){if(e!==rollback) throw e;}
finally{await sqlClient.end();}
console.log("Phase36 lifecycle database integration passed (synthetic data rolled back)");
