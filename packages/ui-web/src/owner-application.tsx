"use client";
import React,{useCallback,useEffect,useRef,useState} from "react";
import {usePreferences} from "./index";
import {activationText,blankOwnerDetails,ownerFields,ownerText,ownerState,type OwnerDetails,type OwnerApplication,type OwnerView,type OwnerLocale} from "./owner-application-model";
import {countryOptions,provinceOptions,locationCopy} from "./owner-location-catalog";
const API=process.env.NEXT_PUBLIC_API_URL||"http://localhost:4000", root="/v1/owner-applications";
class RequestError extends Error{constructor(public status:number,public code:string){super(code)}}
async function request<T>(path:string,method="GET",body?:unknown):Promise<T>{
 const r=await fetch(API+root+path,{method,credentials:"include",cache:"no-store",headers:body===undefined?{}:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw new RequestError(r.status,data.code||"REQUEST_FAILED");return data as T;
}
export function OwnerApplicationLink(){const {locale}=usePreferences();return <a className="btn btn-secondary" href="/account/clinic-ownership">{ownerText[locale as OwnerLocale].title}</a>}
export function OwnerApplicationPortal({audience="patient"}:{audience?:"patient"|"clinic"}){
 const {locale}=usePreferences(),lang=locale as OwnerLocale,t=ownerText[lang];
 const [data,setData]=useState<OwnerView|null>(null),[form,setForm]=useState<OwnerDetails>({...blankOwnerDetails}),[attested,setAttested]=useState(false),[dirty,setDirty]=useState(false);
 const [plan,setPlan]=useState(""),[accepted,setAccepted]=useState(false);
 const at=activationText[lang],location=locationCopy[lang],country=form.country||"AF";
 const countryChoices=React.useMemo(()=>countryOptions(lang),[lang]),provinceChoices=React.useMemo(()=>provinceOptions(lang),[lang]);
 const [busy,setBusy]=useState(true),[err,setErr]=useState(""),[code,setCode]=useState(""),[notice,setNotice]=useState("");
 const generation=useRef(0),fileRef=useRef<HTMLInputElement>(null);
 const update=useCallback((next:OwnerView|null)=>{setData(next);setForm({...blankOwnerDetails,...next?.application.details});setDirty(false);setAttested(false);setPlan("");setAccepted(false);if(fileRef.current)fileRef.current.value=""},[]);
 const load=useCallback(async()=>{const ticket=++generation.current;setBusy(true);setErr("");setCode("");try{
  const list=await request<{applications:OwnerApplication[]}>("");
  const first=list.applications.find(x=>["draft","submitted","needs_info","approved_pending_plan"].includes(x.state))||list.applications[0];
  const next=first?await request<OwnerView>("/"+first.id):null;if(ticket===generation.current)update(next);
 }catch(e){if(ticket===generation.current){update(null);setCode(e instanceof RequestError?e.code:"REQUEST_FAILED");setErr("error")}}
 finally{if(ticket===generation.current)setBusy(false)}},[update]);
 useEffect(()=>{void load();return()=>{generation.current++}},[load]);
 const a=data?.application,editable=a?.state==="draft"||a?.state==="needs_info";
 async function act(work:()=>Promise<unknown>,message=""){const ticket=++generation.current;setBusy(true);setErr("");setCode("");setNotice("");try{await work();if(ticket!==generation.current)return;await load();setNotice(message)}
 catch(e){if(ticket===generation.current){setErr("error");setCode(e instanceof RequestError?e.code:"REQUEST_FAILED");setBusy(false)}}}
 async function upload(file:File){if(!a)return;if(file.size>2097152||file.size<8)throw new RequestError(422,"INVALID_FILE_SIZE");const bytes=new Uint8Array(await file.arrayBuffer());let raw="";for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
 await request("/"+a.id+"/evidence","POST",{revision:a.revision,fileName:file.name,contentBase64:btoa(raw)})}
 const login=audience==="clinic"?"/clinic/login":"/login?next=%2Faccount%2Fclinic-ownership";
 return <main className="p14-page" dir={lang==="en"?"ltr":"rtl"} style={{maxWidth:850,margin:"24px auto",padding:16}}>
 <section className="p14-surface" style={{padding:20,border:"1px solid #dbe4eb",borderRadius:16,display:"grid",gap:16}}>
 <h1>{t.title}</h1><p>{t.intro}</p><p>{t.reviewOnly}</p>
 {busy&&<p role="status">{t.loading}</p>}
 {err&&<p role="alert">{code==="STALE_REVISION"?t.stale:code==="AUTH_REQUIRED"?t.signedOut:code==="EMAIL_VERIFICATION_REQUIRED"?t.verify:t.error}</p>}
 {notice&&<p role="status">{notice}</p>}
 {(code==="AUTH_REQUIRED"||code==="EMAIL_VERIFICATION_REQUIRED")?<a className="btn btn-primary" href={code==="EMAIL_VERIFICATION_REQUIRED"?(audience==="clinic"?"/clinic/verify":"/verify"):login}>{code==="EMAIL_VERIFICATION_REQUIRED"?t.verify:t.login}</a>:
 !a&&!busy&&!err?<button className="btn btn-primary" onClick={()=>void act(()=>request("","POST",{}))}>{t.create}</button>:null}
 {a&&<><h2>{ownerState(lang,a.state)}</h2><p>{a.state==="activated"?at.done:t.approval}</p>
 {a.state==="approved_pending_plan"&&<section style={{display:"grid",gap:12,padding:16,border:"1px solid #b8d6e8",borderRadius:12}}><h3>{at.choose}</h3><p>{at.intro}</p>
 {!data?.plans?.length?<p role="status">{at.noPlans}</p>:<>{data.plans.map(p=><label key={p.id} style={{border:"1px solid #dbe4eb",padding:12,borderRadius:10,display:"grid",gap:6}}><span><input type="radio" name="activation-plan" checked={plan===p.id} disabled={busy} onChange={()=>{setPlan(p.id);setAccepted(false)}}/> <strong>{p.label}</strong> · {at[p.billingPeriod]}</span><span>{at.staff}: {p.staffLimit} · {at.branches}: {p.branchLimit}</span><small>{at.noCharge}</small></label>)}
 <label><input type="checkbox" checked={accepted} disabled={busy||!plan} onChange={e=>setAccepted(e.target.checked)}/> {at.accept}</label><button className="btn btn-primary" disabled={busy||!plan||!accepted} onClick={()=>void act(()=>request("/"+a.id+"/activate","POST",{revision:a.revision,planVersionId:plan,idempotencyKey:a.id+":"+plan,accepted:true}),at.done)}>{at.activate}</button></>}</section>}
 {a.state==="activated"&&data?.activation&&<section style={{padding:16,border:"1px solid #b8d6e8",borderRadius:12}}><h3>{data.activation.clinicName}</h3><p>{data.activation.planLabel} · {at[data.activation.billingPeriod]}</p><p>{at.period}: {new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeZone:"Asia/Kabul"}).format(new Date(data.activation.periodEndsAt))}</p><a className="btn btn-primary" href={audience==="clinic"?"/clinic":(process.env.NEXT_PUBLIC_CLINIC_WEB_URL||"https://dandanlink-clinic-alisina.onrender.com")+"/clinic"}>{at.open}</a></section>}
 <div style={{display:"grid",gap:12,gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))"}}>
 {country!=="AF"&&<p role="status">{location.international}</p>}
 {ownerFields.filter(k=>k!=="district"||Boolean(form.district)).map(k=><label key={k} style={{display:"grid",gap:5}}>{k==="city"?location.city:k==="province"&&country!=="AF"?location.region:t[k]}{k==="country"?<select disabled={!editable||busy} value={country} onChange={e=>{setForm({...form,country:e.target.value,province:"",city:"",district:""});setDirty(true)}}>{countryChoices.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select>:k==="province"&&country==="AF"?<select disabled={!editable||busy} value={form.province} onChange={e=>{setForm({...form,province:e.target.value});setDirty(true)}}><option value="">{location.choose}</option>{form.province&&!provinceChoices.some(x=>x.value===form.province)&&<option value={form.province}>{form.province}</option>}{provinceChoices.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select>:k==="clinicType"?<select disabled={!editable||busy} value={form[k]} onChange={e=>{setForm({...form,[k]:e.target.value});setDirty(true)}}>{(["solo","office","specialty"] as const).map(v=><option key={v} value={v}>{t[v]}</option>)}</select>:
 <input disabled={!editable||busy} value={form[k]} maxLength={k==="address"?250:k==="email"?160:120} onChange={e=>{setForm({...form,[k]:e.target.value});setDirty(true)}}/>}</label>)}</div>
 {editable&&<button className="btn btn-secondary" disabled={busy} onClick={()=>void act(()=>request("/"+a.id,"PUT",{revision:a.revision,details:form}),t.saved)}>{t.save}</button>}
 <h3>{t.license}</h3>{data?.documents.map(d=><div key={d.id} style={{display:"flex",justifyContent:"space-between",gap:10}}><span dir="auto">{d.fileName}</span>{a.state==="draft"&&<button className="btn btn-secondary" disabled={busy||dirty} onClick={()=>void act(()=>request("/"+a.id+"/evidence/"+d.id,"DELETE",{revision:a.revision}))}>{t.remove}</button>}</div>)}
 {editable&&<><input ref={fileRef} aria-label={t.upload} type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy||dirty} onChange={e=>{const file=e.target.files?.[0];if(file)void act(()=>upload(file),t.uploaded)}}/>
 <p>{t.required}</p><label><input type="checkbox" disabled={busy||dirty} checked={attested} onChange={e=>setAttested(e.target.checked)}/> {t.attest}</label>
 <button className="btn btn-primary" disabled={busy||dirty||!attested||!data?.documents.length} onClick={()=>void act(()=>request("/"+a.id+"/submit","POST",{revision:a.revision,attested:true}))}>{t.submit}</button></>}
 {!!data?.reviews.length&&<section><h3>{t.review}</h3>{data.reviews.map((r,i)=><p key={i} dir="auto">{ownerState(lang,r.decision==="approve"?"approved_pending_plan":r.decision==="reject"?"rejected":"needs_info")}: {r.reason}</p>)}</section>}
 {(a.state==="rejected"||a.state==="activated")&&<button className="btn btn-primary" disabled={busy} onClick={()=>void act(()=>request("","POST",{}))}>{t.create}</button>}</>}
 <button className="btn btn-secondary" disabled={busy} onClick={()=>void load()}>{t.refresh}</button>
 </section></main>
}
