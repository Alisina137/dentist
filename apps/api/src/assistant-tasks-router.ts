import {randomUUID} from "node:crypto";
import {Router,type Response,type NextFunction} from "express";
import {sqlClient} from "@dandanlink/db";
import {scope,fail,type StaffRequest} from "./staff-access.js";
const wrap=(fn:(req:StaffRequest,res:Response)=>Promise<void>)=>(req:StaffRequest,res:Response,next:NextFunction)=>{fn(req,res).catch(next)};
const cid=(req:StaffRequest)=>String(req.params.clinicId);
async function authority(req:StaffRequest,tx:any,lock=false){
 const ctx=await scope(req,cid(req)),appointmentId=String(req.params.appointmentId);
 const [a]=lock?await tx`SELECT id,provider_membership_id,status FROM clinic_appointments WHERE clinic_id=${cid(req)} AND id=${appointmentId} FOR UPDATE`:await tx`SELECT id,provider_membership_id,status FROM clinic_appointments WHERE clinic_id=${cid(req)} AND id=${appointmentId}`;
 if(!a)fail(404,"APPOINTMENT_NOT_FOUND");
 if(ctx.role!=="owner"&&!(ctx.clinicalAuthorized&&a.provider_membership_id===ctx.membership.id))fail(403,"TASK_ASSIGNMENT_DENIED");
 return {ctx,a};
}
export function assistantTasksRouter(){
 const r=Router({mergeParams:true});
 r.get("/",wrap(async(req,res)=>{
  const {a}=await authority(req,sqlClient);
  const candidates=await sqlClient`SELECT m.id AS "membershipId",u.name FROM clinic_memberships m JOIN auth_users u ON u.id=m.user_id WHERE m.clinic_id=${cid(req)} AND m.role='assistant' AND m.status='active' ORDER BY u.name,m.id LIMIT 500`;
  const tasks=await sqlClient`SELECT t.assistant_membership_id AS "membershipId",u.name,t.assigned_at AS "assignedAt",t.revoked_at AS "revokedAt" FROM clinic_assistant_tasks t JOIN clinic_memberships m ON m.id=t.assistant_membership_id AND m.clinic_id=t.clinic_id JOIN auth_users u ON u.id=m.user_id WHERE t.clinic_id=${cid(req)} AND t.appointment_id=${a.id} ORDER BY t.assigned_at DESC`;
  res.json({candidates,tasks,canAssign:["confirmed","arrived","in_treatment"].includes(a.status)});
 }));
 r.put("/:membershipId",wrap(async(req,res)=>{
  if(typeof req.body?.assigned!=="boolean"||Object.keys(req.body).some(k=>k!=="assigned"))fail(422,"INVALID_ASSIGNMENT");
  const assigned=req.body.assigned,actor=req.actor!.id,mid=String(req.params.membershipId);
  await sqlClient.begin(async tx=>{
   await tx`SELECT id FROM clinics WHERE id=${cid(req)} FOR UPDATE`;
   const {a,ctx}=await authority(req,tx,true);
   const [live]=await tx`SELECT m.id,m.role,m.status FROM clinic_memberships m JOIN clinics c ON c.id=m.clinic_id WHERE m.id=${ctx.membership.id} AND m.clinic_id=${cid(req)} AND m.user_id=${actor} AND m.status='active' AND c.status='approved' FOR SHARE OF m,c`;
   if(!live||live.role!==ctx.role)fail(403,"TASK_ASSIGNMENT_DENIED");
   const [m]=await tx`SELECT id,role,status FROM clinic_memberships WHERE clinic_id=${cid(req)} AND id=${mid} FOR UPDATE`;
   if(!m)fail(404,"STAFF_NOT_FOUND");
   if(assigned){
    if(m.role!=="assistant"||m.status!=="active"||!["confirmed","arrived","in_treatment"].includes(a.status))fail(409,"ASSIGNMENT_UNAVAILABLE");
    await tx`INSERT INTO clinic_assistant_tasks(appointment_id,clinic_id,assistant_membership_id,assigned_by) VALUES(${a.id},${cid(req)},${mid},${actor}) ON CONFLICT(appointment_id,assistant_membership_id) DO UPDATE SET assigned_by=EXCLUDED.assigned_by,assigned_at=now(),revoked_at=NULL,revoked_by=NULL WHERE clinic_assistant_tasks.revoked_at IS NOT NULL`;
   }else{
    await tx`UPDATE clinic_assistant_tasks SET revoked_at=now(),revoked_by=${actor} WHERE clinic_id=${cid(req)} AND appointment_id=${a.id} AND assistant_membership_id=${mid} AND revoked_at IS NULL`;
   }
   await tx`INSERT INTO audit_events(id,actor_id,clinic_id,action,subject_type,subject_id,outcome) VALUES(${randomUUID()},${actor},${cid(req)},${assigned?"assistant.task.assigned":"assistant.task.revoked"},'appointment',${a.id},'success')`;
  });
  res.json({assigned});
 }));return r;
}
