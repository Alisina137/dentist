/**
 * Mailjet Send API v3.1 over HTTPS 443 (no SMTP sockets needed on Render Free).
 * NEVER log message contents, authentication headers, provider response bodies
 * or exception objects that may contain personal information or credentials.
 */
export type MailjetMessage={to:string;subject:string;text:string;customId?:string};
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function mailjetConfigured(e:NodeJS.ProcessEnv=process.env):boolean{
 return Boolean(e.MAILJET_API_KEY?.trim()&&e.MAILJET_SECRET_KEY?.trim()&&
  e.MAILJET_SENDER_EMAIL?.trim()&&emailPattern.test(e.MAILJET_SENDER_EMAIL!));
}
export async function sendViaMailjetApi(
 {to,subject,text,customId}:MailjetMessage,
 request:typeof fetch=fetch
):Promise<void>{
 if(!mailjetConfigured())throw new Error("Mailjet email is not configured");
 if(!emailPattern.test(to)||!subject.trim()||!text.trim())
  throw new Error("Invalid transactional email parameters");
 if(customId&&(customId.length>128||!/^[A-Za-z0-9_/:.-]+$/.test(customId)))
  throw new Error("Invalid Mailjet message tracking ID");
 const message:Record<string,unknown>={
  From:{Email:process.env.MAILJET_SENDER_EMAIL,Name:"DandanLink"},
  To:[{Email:to}],Subject:subject,TextPart:text
 };
 // CustomID is for message tracing, NOT server-side deduplication.
 if(customId)message.CustomID=customId;
 const response=await request("https://api.mailjet.com/v3.1/send",{
  method:"POST",redirect:"error",
  headers:{"Content-Type":"application/json",
   Authorization:"Basic "+Buffer.from(
    process.env.MAILJET_API_KEY+":"+process.env.MAILJET_SECRET_KEY
   ).toString("base64")},
  body:JSON.stringify({Messages:[message]}),
  signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)throw new Error("Mailjet email API rejected send (HTTP "+response.status+")");
 // Mailjet can return HTTP 200 with a message-level failure; fail closed.
 const body=(await response.json()) as {Messages?:Array<{Status?:string}>};
 if(body.Messages?.length!==1||body.Messages[0]?.Status!=="success")
  throw new Error("Mailjet email API did not accept message");
}
