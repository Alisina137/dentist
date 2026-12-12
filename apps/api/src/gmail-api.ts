import nodemailer from "nodemailer";

/**
 * Gmail API delivery over HTTPS (443), usable on Render Free where outbound
 * SMTP ports 25/465/587 are blocked. Tokens and private message bodies never
 * appear in error messages or logs.
 *
 * The OAuth grant must include only the Gmail send scope:
 * https://www.googleapis.com/auth/gmail.send
 */
export type GmailMessage = {to:string;subject:string;text:string};

export function gmailApiConfigured(env:NodeJS.ProcessEnv=process.env):boolean{
 return ["GMAIL_OAUTH_CLIENT_ID","GMAIL_OAUTH_CLIENT_SECRET",
  "GMAIL_OAUTH_REFRESH_TOKEN","GMAIL_FROM"].every(key=>Boolean(env[key]?.trim()));
}

export async function sendViaGmailApi(
 {to,subject,text}:GmailMessage,
 request:typeof fetch=fetch
):Promise<void>{
 if(!gmailApiConfigured())throw new Error("Gmail API delivery is not configured");
 const {GMAIL_OAUTH_CLIENT_ID:clientId,GMAIL_OAUTH_CLIENT_SECRET:clientSecret,
  GMAIL_OAUTH_REFRESH_TOKEN:refreshToken,GMAIL_FROM:from}=process.env;
 // No user-supplied endpoint or redirect is allowed in this server-side flow.
 const tokenResponse=await request("https://oauth2.googleapis.com/token",{
  method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({client_id:clientId!,client_secret:clientSecret!,
   refresh_token:refreshToken!,grant_type:"refresh_token"}),
  signal:AbortSignal.timeout(10000)
 });
 if(!tokenResponse.ok)throw new Error("Gmail OAuth token refresh failed");
 const token=(await tokenResponse.json()) as {access_token?:string};
 if(!token.access_token)throw new Error("Gmail OAuth token response missing access token");

 // Nodemailer constructs RFC-compliant MIME headers and handles encoding.
 // streamTransport does not contact any SMTP host or open any socket.
 const mimeTransport=nodemailer.createTransport({
  streamTransport:true,buffer:true,newline:"unix"
 });
 const result=await mimeTransport.sendMail({from,to,subject,text});
 if(!Buffer.isBuffer(result.message))
  throw new Error("Gmail API email MIME preparation failed");

 const sent=await request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{
  method:"POST",
  headers:{"Content-Type":"application/json",
   Authorization:`Bearer ${token.access_token}`},
  body:JSON.stringify({raw:result.message.toString("base64url")}),
  signal:AbortSignal.timeout(10000)
 });
 if(!sent.ok)throw new Error("Gmail API delivery failed (HTTP "+sent.status+")");
}
