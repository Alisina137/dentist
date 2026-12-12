/**
 * Brevo transactional email via HTTPS, without SMTP ports or additional SDKs.
 * Do not log provider responses or credentials: they may contain sensitive data.
 */
export type BrevoMessage={to:string;subject:string;text:string};
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function brevoConfigured(env:NodeJS.ProcessEnv=process.env):boolean{
 return Boolean(env.BREVO_API_KEY?.trim()&&env.BREVO_SENDER_EMAIL?.trim()&&
  emailPattern.test(env.BREVO_SENDER_EMAIL!));
}
export async function sendViaBrevoApi(
 {to,subject,text}:BrevoMessage,request:typeof fetch=fetch
):Promise<void>{
 if(!brevoConfigured())throw new Error("Brevo transactional email is not configured");
 if(!emailPattern.test(to)||!subject.trim()||!text.trim())
  throw new Error("Invalid transactional email parameters");
 const result=await request("https://api.brevo.com/v3/smtp/email",{
  method:"POST",
  redirect:"error",
  headers:{"accept":"application/json","content-type":"application/json",
   "api-key":process.env.BREVO_API_KEY!},
  body:JSON.stringify({
   sender:{name:"DandanLink",email:process.env.BREVO_SENDER_EMAIL},
   to:[{email:to}],subject,textContent:text
  }),
  signal:AbortSignal.timeout(10000)
 });
 if(!result.ok)throw new Error("Brevo transactional email API rejected send (HTTP "+result.status+")");
}
