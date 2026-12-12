/**
 * Resend email delivery over HTTPS on Render Free.
 * Keys, provider response bodies and private email content must never be logged.
 */
export type ResendMessage={to:string;subject:string;text:string;idempotencyKey?:string};
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function resendConfigured(e:NodeJS.ProcessEnv=process.env):boolean{
 return Boolean(e.RESEND_API_KEY?.trim()&&e.RESEND_FROM_EMAIL?.trim()&&
  emailPattern.test(e.RESEND_FROM_EMAIL!));
}
export async function sendViaResendApi(
 {to,subject,text,idempotencyKey}:ResendMessage,
 request:typeof fetch=fetch
):Promise<void>{
 if(!resendConfigured())throw new Error("Resend email is not configured");
 if(!emailPattern.test(to)||!subject.trim()||!text.trim())
  throw new Error("Invalid transactional email parameters");
 const headers:Record<string,string>={
  "Authorization":"Bearer "+process.env.RESEND_API_KEY!,
  "Content-Type":"application/json"
 };
 if(idempotencyKey){
  if(idempotencyKey.length>256||!/^[-A-Za-z0-9_/:.]+$/.test(idempotencyKey))
   throw new Error("Invalid Resend idempotency key");
  headers["Idempotency-Key"]=idempotencyKey;
 }
 const result=await request("https://api.resend.com/emails",{
  method:"POST",redirect:"error",headers,
  body:JSON.stringify({
   from:"DandanLink <"+process.env.RESEND_FROM_EMAIL+">",
   to:[to],subject,text
  }),
  signal:AbortSignal.timeout(10000)
 });
 if(!result.ok)throw new Error("Resend email API rejected send (HTTP "+result.status+")");
}
