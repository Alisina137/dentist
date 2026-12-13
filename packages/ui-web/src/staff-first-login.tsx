"use client";
import React,{useEffect,useRef,useState} from "react";
export const activationCopy={
 en:{title:"First staff login",login:"Email or staff username",help:"Enter the credentials provided by your clinic owner and choose both new credentials.",temporaryUsername:"Temporary username",temporaryPassword:"Temporary password",username:"New username",password:"New password (12+ characters)",confirm:"Repeat new password",activate:"Activate",cancel:"Back",success:"Account activated. Sign in with your new credentials.",error:"Activation unsuccessful. Check your details or ask your clinic owner for replacement credentials."},
 "fa-AF":{title:"ورود اول کارمند",login:"ایمیل یا نام کاربری",help:"معلومات موقت صاحب کلینیک را وارد کنید و نام کاربری و رمز جدید انتخاب کنید.",temporaryUsername:"نام کاربری موقت",temporaryPassword:"رمز موقت",username:"نام کاربری جدید",password:"رمز جدید (حداقل ۱۲ کاراکتر)",confirm:"تکرار رمز",activate:"فعال‌سازی",cancel:"بازگشت",success:"حساب فعال شد. با معلومات جدید وارد شوید.",error:"فعال‌سازی ناموفق بود. معلومات را بررسی کنید یا از صاحب کلینیک معلومات جدید بگیرید."},
 "ps-AF":{title:"د کارکوونکي لومړی ننوتل",login:"برېښنالیک یا کارن نوم",help:"لنډمهالي معلومات دننه کړئ او نوی نوم او پټنوم وټاکئ.",temporaryUsername:"لنډمهالی نوم",temporaryPassword:"لنډمهالی پټنوم",username:"نوی نوم",password:"نوی پټنوم (۱۲ توري)",confirm:"پټنوم بیا ولیکئ",activate:"فعالول",cancel:"بېرته",success:"حساب فعال شو. په نویو معلوماتو ننوځئ.",error:"فعالول ناکام شول. معلومات وګورئ یا له خاوند څخه نوي معلومات وغواړئ."}
} as const;
export function staffLoginEmail(input:string){const s=input.trim().toLowerCase();return s.includes("@")?s:s+"@staff.dandanlink.invalid"}
export function StaffFirstLogin({locale,api,onCancel,onSuccess}:{locale:keyof typeof activationCopy;api:string;onCancel:()=>void;onSuccess:(username:string)=>void}){
 const t=activationCopy[locale],[temporaryUsername,setTemporaryUsername]=useState(""),[temporaryPassword,setTemporaryPassword]=useState(""),[username,setUsername]=useState(""),[password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const gen=useRef(0);
 useEffect(()=>{const hide=()=>{if(document.hidden){gen.current++;setTemporaryUsername("");setTemporaryPassword("");setPassword("");setConfirm("");setBusy(false)}};document.addEventListener("visibilitychange",hide);return()=>{gen.current++;document.removeEventListener("visibilitychange",hide)}},[]);
 const valid=temporaryUsername.length>0&&temporaryPassword.length>0&&username.trim().length>=4&&password.length>=12&&password===confirm&&password!==temporaryPassword;
 return <form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!valid||busy)return;const n=gen.current;setBusy(true);setError(false);try{
 const r=await fetch(api+"/v1/staff-activation",{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({temporaryUsername,temporaryPassword,username,password})});
 const d=await r.json();if(!r.ok||d.activated!==true)throw Error("ACTIVATION_FAILED");if(n===gen.current)onSuccess(username.trim().toLowerCase());
 }catch{if(n===gen.current){setError(true);setTemporaryPassword("");setPassword("");setConfirm("")}}finally{if(n===gen.current)setBusy(false)}}}>
 <h2>{t.title}</h2><p>{t.help}</p>
 <label className="field">{t.temporaryUsername}<input value={temporaryUsername} onChange={e=>setTemporaryUsername(e.target.value)} autoComplete="off" required maxLength={30}/></label>
 <label className="field">{t.temporaryPassword}<input type="password" value={temporaryPassword} onChange={e=>setTemporaryPassword(e.target.value)} autoComplete="off" required maxLength={24}/></label>
 <label className="field">{t.username}<input value={username} onChange={e=>setUsername(e.target.value)} autoComplete="off" required maxLength={40}/></label>
 <label className="field">{t.password}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password" required minLength={12} maxLength={128}/></label>
 <label className="field">{t.confirm}<input type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="new-password" required maxLength={128}/></label>
 {error&&<p role="alert">{t.error}</p>}<button type="submit" className="btn btn-primary" disabled={busy||!valid}>{t.activate}</button><button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>{t.cancel}</button>
 </form>
}
