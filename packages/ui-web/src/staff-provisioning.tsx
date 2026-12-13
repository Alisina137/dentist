"use client";
import React,{useState,useEffect,useRef} from "react";
import {provisioningText,type StaffRole41,type StaffRow41,type StaffCredential41} from "./staff-provisioning-model";
import {usePreferences} from "./index";
export function StaffProvisioning({clinicId,mfa,request}:{clinicId:string;mfa:boolean;request:(path:string,method?:string,body?:unknown,signal?:AbortSignal)=>Promise<any>}){
 const {locale}=usePreferences(),t=provisioningText[locale as keyof typeof provisioningText]||provisioningText.en;
 const root="/clinics/"+encodeURIComponent(clinicId)+"/provisioning";
 const [name,setName]=useState(""),[role,setRole]=useState<StaffRole41>("receptionist"),[rows,setRows]=useState<StaffRow41[]|null>(null);
 const [secret,setSecret]=useState<StaffCredential41|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false),[revision,refresh]=useState(0),[confirm,setConfirm]=useState<{id:string;action:"reissue"|"revoke"}|null>(null);
 const gen=useRef(0),visible=useRef(true);
 useEffect(()=>{visible.current=true;const hide=()=>{visible.current=!document.hidden;if(document.hidden){gen.current++;setSecret(null);setBusy(false);setRows(null);setConfirm(null);setName("");}else refresh(v=>v+1)};document.addEventListener("visibilitychange",hide);return()=>{visible.current=false;gen.current++;document.removeEventListener("visibilitychange",hide)}},[]);
 useEffect(()=>{const c=new AbortController();setRows(null);if(!mfa)return;void request(root,"GET",undefined,c.signal).then(r=>{if(!c.signal.aborted&&visible.current)setRows(r.credentials)}).catch(()=>{if(!c.signal.aborted)setError(true)});return()=>c.abort()},[root,mfa,revision,request]);
 async function act(path:string,body:unknown){
  if(busy||!mfa)return;const n=gen.current;setBusy(true);setError(false);setSecret(null);setConfirm(null);
  try{const r=await request(root+path,"POST",body);if(n!==gen.current||!visible.current)return;setSecret(r.credential||null);setName("");refresh(v=>v+1)}
  catch{if(n===gen.current&&visible.current){setError(true);refresh(v=>v+1)}}finally{if(n===gen.current)setBusy(false)}
 }
 return <section className="card panel staff-gap" dir={locale==="en"?"ltr":"rtl"}>
  <h2>{t.title}</h2><p>{t.intro}</p><p>{t.notice}</p>
  {!mfa?<p role="alert">{t.mfa}</p>:<>
  {error&&<p role="alert">{t.error}</p>}
  <form className="staff-gap" onSubmit={e=>{e.preventDefault();if(name.trim().length>=2)void act("",{name:name.trim(),role})}}>
   <label>{t.name}<input value={name} maxLength={120} minLength={2} required disabled={busy} onChange={e=>setName(e.target.value)}/></label>
   <label>{t.role}<select value={role} disabled={busy} onChange={e=>setRole(e.target.value as StaffRole41)}>{(["dentist","receptionist","assistant"] as const).map(v=><option value={v} key={v}>{t[v]}</option>)}</select></label>
   <button type="submit" className="btn btn-primary" disabled={busy||name.trim().length<2}>{t.create}</button>
  </form>
  {secret&&<section className="card panel staff-gap" role="status"><strong>{t.ready}</strong><span>{t.username}: <bdi>{secret.temporaryUsername}</bdi></span><span>{t.password}: <bdi>{secret.temporaryPassword}</bdi></span><span>{t.expires}: {new Date(secret.expiresAt).toLocaleString(locale)}</span><button className="btn btn-secondary" onClick={()=>setSecret(null)}>{t.close}</button></section>}
  <div className="phase-row"><h3>{t.list}</h3><button className="btn btn-secondary" disabled={busy} onClick={()=>refresh(v=>v+1)}>{t.refresh}</button></div>
  {!rows?<p>{t.loading}</p>:rows.length===0?<p>{t.empty}</p>:rows.map(row=><div className="card panel staff-gap" key={row.id}><strong dir="auto">{row.name}</strong><span>{t[row.role]} · {t[row.state]}</span><small>{t.expires}: {new Date(row.expiresAt).toLocaleString(locale)}</small>{row.membershipStatus==="suspended"&&row.state!=="consumed"&&<div className="phase-actions"><button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setConfirm({id:row.membershipId,action:"reissue"})}>{t.reissue}</button><button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setConfirm({id:row.membershipId,action:"revoke"})}>{t.revoke}</button></div>}{confirm?.id===row.membershipId&&<div role="group"><p>{t.confirm}: {t[confirm.action]}</p><button type="button" className="btn btn-primary" disabled={busy} onClick={()=>void act("/"+confirm.id+"/"+confirm.action,{})}>{t.confirm}</button><button type="button" className="btn btn-secondary" onClick={()=>setConfirm(null)}>{t.cancel}</button></div>}</div>)}
  </>}
 </section>
}
