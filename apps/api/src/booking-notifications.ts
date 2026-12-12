import {sqlClient} from "@dandanlink/db";
import nodemailer from "nodemailer";
import {mailjetConfigured,sendViaMailjetApi} from "./mailjet-api.js";
import {operationalAlerts} from "./phase30-observability.js";

/** SMTP outbox worker. Never sends names, clinical notes, prices or
 * appointment times in email; those are available after secure login.
 * Missing email provider configuration or consent does not undo the booking transaction.
 */
function mailAvailable(){
 if(process.env.MAIL_TRANSPORT==="mailjet-api")return mailjetConfigured();
 return Boolean(process.env.SMTP_HOST&&process.env.SMTP_USER&&
  process.env.SMTP_PASSWORD&&process.env.SMTP_FROM);
}
const MAX_ATTEMPTS=5;
let processing=false;
async function processOne(){
 // PostgreSQL-safe claim; multiple API instances cannot claim same row.
 const jobs=await sqlClient.begin(async tx=>{
  const candidates=await tx`SELECT n.id,n.user_id,n.event_name,n.attempt_count,
    pref.email_booking,pref.email_updates,u.email
    FROM patient_booking_notifications n
    JOIN patient_notification_preferences pref ON pref.user_id=n.user_id
    JOIN auth_users u ON u.id=n.user_id
    WHERE n.status IN ('pending','processing') AND n.available_at<=now()
    ORDER BY n.created_at ASC LIMIT 1 FOR UPDATE OF n SKIP LOCKED`;
  if(!candidates.length)return [];
  const item=candidates[0],opted=item.event_name==="requested"||item.event_name==="confirmed"||
    item.event_name==="accepted" ?item.email_booking:item.email_updates;
  if(!opted){
   await tx`UPDATE patient_booking_notifications SET status='skipped',
    last_error_code='CONSENT_OFF' WHERE id=${item.id}`;
   return [];
  }
  // Leave queue pending until an email provider is actually configured.
  if(!mailAvailable())operationalAlerts.recordSignal("notification_transport_unconfigured");
  if(!mailAvailable())return [];
  await tx`UPDATE patient_booking_notifications SET status='processing',
    attempt_count=attempt_count+1,available_at=now()+interval '2 minutes'
    WHERE id=${item.id}`;
  return [item];
 });
 if(!jobs.length)return false;
 const item=jobs[0];
 try{
  const portal=process.env.PATIENT_WEB_URL||"http://localhost:3002";
  const subject="DandanLink appointment update";
  const text="Your appointment status has changed. Sign in to your DandanLink account to review it: "+
   portal+"/appointments\n\nNo medical information is included in this message.";
  if(process.env.MAIL_TRANSPORT==="mailjet-api"){
   await sendViaMailjetApi({to:item.email,subject,text,customId:"booking-notification/"+item.id});
  }else{
   const transport=nodemailer.createTransport({
    host:process.env.SMTP_HOST,
    port:Number(process.env.SMTP_PORT||"587"),
    secure:process.env.SMTP_SECURE==="true",
    requireTLS:process.env.NODE_ENV==="production"&&process.env.SMTP_SECURE!=="true",
    auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},
    connectionTimeout:8000,greetingTimeout:8000,socketTimeout:10000
   });
   await transport.sendMail({from:process.env.SMTP_FROM,to:item.email,subject,text});
  }
  await sqlClient`UPDATE patient_booking_notifications SET status='sent',
    sent_at=now(),last_error_code=NULL WHERE id=${item.id}`;
 }catch(e){
  const nextAttempt=Number(item.attempt_count)+1;
  const final=nextAttempt>=MAX_ATTEMPTS;
  const delay=Math.min(60*2**nextAttempt,3600);
  await sqlClient`UPDATE patient_booking_notifications SET
    status=${final?"failed":"pending"},
    available_at=now()+${delay}*interval '1 second',
    last_error_code='EMAIL_DELIVERY_FAILED' WHERE id=${item.id}`;
  if(final)operationalAlerts.recordSignal("notification_delivery_exhausted");
  console.error("[booking-notifications] email delivery failed; job retained for retry");
 }
 return true;
}
export function startBookingNotificationWorker(){
 let ticks=0,stopping=false;
 let runningTick:Promise<void>|null=null;
 const tick=async()=>{
  if(stopping)return;
  if(processing)return;
  processing=true;
  try{
   // Bounded work per tick, so API requests and authentication stay responsive.
   for(let i=0;i<8&&!stopping;i++)if(!await processOne())break;
   // Every ~5 minutes, examine only aggregate queue state. No personal
   // columns or raw SMTP errors are selected or reported in alerts.
   if(++ticks%10===0){
    const [backlog]=await sqlClient`SELECT COUNT(*)::integer AS total
      FROM patient_booking_notifications
      WHERE status='failed' OR (status IN ('pending','processing')
       AND created_at<now()-interval '20 minutes')`;
    if(Number(backlog?.total||0)>0)
     operationalAlerts.recordSignal("notification_queue_stale");
   }
  }catch(e){
   operationalAlerts.recordSignal("notification_worker_failed");
   console.error("[booking-notifications] worker unavailable",
    e instanceof Error?e.name:"unknown");
  }finally{processing=false;}
 };
 const startTick=()=>{
  if(stopping||runningTick)return;
  const task=tick();
  runningTick=task;
  void task.finally(()=>{if(runningTick===task)runningTick=null});
 };
 const timer=setInterval(startTick,30000);
 timer.unref();
 startTick();
 // Stop new claims before waiting for the active SMTP/DB operation to settle.
 // A shutdown may time out at the API level; do not pretend delivery succeeded.
 return async()=>{
  stopping=true;
  clearInterval(timer);
  if(runningTick)await runningTick;
 };
}
