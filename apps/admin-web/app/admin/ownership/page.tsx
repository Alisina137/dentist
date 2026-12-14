"use client";
import React,{useCallback,useEffect,useRef,useState} from "react";
import {usePreferences} from "@dandanlink/ui";
import "./ownership-review.css";
type Locale="en"|"fa-AF"|"ps-AF";
type Decision="approve"|"reject"|"needs_info";
type Item={id:string;state:string;revision:number;displayName:string;city:string;province:string;submittedAt:string;updatedAt:string};
type Detail={application:{id:string;state:string;revision:number;details:Record<string,string>;submittedAt:string;attestedAt:string;applicantName:string;applicantEmail:string;applicantVerified:boolean;canReview:boolean};documents:{id:string;kind:string;fileName:string;mime:string;sizeBytes:number;available:boolean}[];reviews:{decision:Decision;reason:string;revision:number;createdAt:string;reviewerName:string}[]};
type Queue={applications:Item[];total:number;page:number;pageSize:number;counts:{state:string;total:number}[]};
const API=process.env.NEXT_PUBLIC_API_URL||"http://localhost:4000",ROOT="/v1/admin/owner-applications";
const states=["submitted","needs_info","approved_pending_plan","rejected","activated"] as const;
const fields=["legalName","displayName","clinicType","country","province","city","district","address","phone","email","licenseNumber","plannedDentistCount"] as const;
const words={
 en:{title:"Clinic ownership applications",intro:"Review verified applicants and license evidence. Approval permits later plan selection; it does not grant ownership or require payment.",search:"Search clinic, city or province",all:"All submitted applications",submitted:"Pending review",needs_info:"Needs information",approved_pending_plan:"Approved — plan pending",rejected:"Rejected",activated:"Activated",refresh:"Refresh",previous:"Previous",next:"Next",empty:"No matching applications",loading:"Loading…",error:"Request failed. Refresh and check your access.",conflict:"Another reviewer or applicant changed this application. Refresh before continuing.",select:"Open application",details:"Clinic information",applicant:"Applicant",verified:"Verified email",unverified:"Email not verified",documents:"License documents",download:"Download",unavailable:"Unavailable",history:"Decision history",reason:"Reason for applicant (required)",confirm:"Type the clinic display name to confirm",evidence:"I independently checked the clinic details and license evidence.",approve:"Approve",reject:"Reject",requestInfo:"Request information",decision:"Review decision",submit:"Confirm decision",cancel:"Close detail",success:"Decision recorded successfully.",warning:"Download documents only in a secure review environment. Never open unexpected or untrusted documents; file signature checks are not malware scanning.",locked:"Only a currently submitted application can be reviewed.",legalName:"Legal name",displayName:"Display name",clinicType:"Clinic type",country:"Country",province:"Province",city:"City",district:"District",address:"Address",phone:"Phone",email:"Clinic email",licenseNumber:"License number",plannedDentistCount:"Planned dentists",solo:"Solo practice",office:"Dental office",specialty:"Specialty clinic",total:"Applications",submittedDate:"Submitted",current:"Current information",reviewOnly:"For review use only; clinical production approval is separate."},
 "fa-AF":{title:"درخواست‌های مالکیت کلینیک",intro:"متقاضیان تأییدشده و اسناد جواز را بررسی کنید. تأیید فقط اجازه انتخاب پلن در مرحله بعد را می‌دهد؛ مالکیت یا پرداخت را فعال نمی‌کند.",search:"جستجوی کلینیک، شهر یا ولایت",all:"تمام درخواست‌های ارسال‌شده",submitted:"در انتظار بررسی",needs_info:"معلومات بیشتر لازم است",approved_pending_plan:"تأیید شده؛ در انتظار پلن",rejected:"رد شده",activated:"فعال شده",refresh:"تازه‌سازی",previous:"قبلی",next:"بعدی",empty:"درخواستی یافت نشد",loading:"در حال بارگذاری…",error:"درخواست ناموفق بود؛ اتصال و دسترسی را بررسی کنید.",conflict:"درخواست تغییر کرده است؛ نخست تازه‌سازی کنید.",select:"بازکردن درخواست",details:"معلومات کلینیک",applicant:"متقاضی",verified:"ایمیل تأیید شده",unverified:"ایمیل تأیید نشده",documents:"اسناد جواز",download:"دانلود",unavailable:"در دسترس نیست",history:"تاریخچه تصمیم",reason:"دلیل برای متقاضی (ضروری)",confirm:"نام نمایشی کلینیک را برای تأیید وارد کنید",evidence:"معلومات و اسناد جواز کلینیک را مستقل بررسی کردم.",approve:"تأیید",reject:"رد",requestInfo:"درخواست معلومات بیشتر",decision:"تصمیم بررسی",submit:"ثبت تصمیم",cancel:"بستن جزئیات",success:"تصمیم با موفقیت ثبت شد.",warning:"اسناد را تنها در محیط امن بررسی دانلود کنید. اسناد ناشناس را باز نکنید؛ بررسی امضای فایل، اسکن بدافزار نیست.",locked:"فقط درخواست ارسال‌شده قابل بررسی است.",legalName:"نام رسمی",displayName:"نام نمایشی",clinicType:"نوع کلینیک",country:"کشور",province:"ولایت",city:"شهر",district:"ناحیه",address:"آدرس",phone:"تماس",email:"ایمیل کلینیک",licenseNumber:"شماره جواز",plannedDentistCount:"تعداد داکتران پیش‌بینی‌شده",solo:"مطب انفرادی",office:"کلینیک دندان",specialty:"کلینیک تخصصی",total:"درخواست‌ها",submittedDate:"تاریخ ارسال",current:"معلومات فعلی",reviewOnly:"فقط برای بررسی؛ تأیید تولید کلینیکی جداگانه است."},
 "ps-AF":{title:"د کلینیک د مالکیت غوښتنلیکونه",intro:"تایید شوي غوښتونکي او د جواز اسناد وڅېړئ. تایید یوازې وروسته د پلان ټاکلو اجازه ورکوي؛ مالکیت یا پیسې نه فعالوي.",search:"کلینیک، ښار یا ولایت ولټوئ",all:"ټولې سپارل شوې غوښتنې",submitted:"کتنې ته منتظر",needs_info:"نور معلومات اړین",approved_pending_plan:"تایید شوی؛ پلان ته منتظر",rejected:"رد شوی",activated:"فعال شوی",refresh:"تازه کول",previous:"مخکینی",next:"راتلونکی",empty:"غوښتنه ونه موندل شوه",loading:"بارېږي…",error:"غوښتنه ناکامه شوه؛ اړیکه او لاسرسی وګورئ.",conflict:"غوښتنه بدله شوې؛ لومړی یې تازه کړئ.",select:"غوښتنه پرانیستل",details:"د کلینیک معلومات",applicant:"غوښتونکی",verified:"برېښنالیک تایید شوی",unverified:"برېښنالیک نه دی تایید شوی",documents:"د جواز اسناد",download:"ښکته کول",unavailable:"شتون نه لري",history:"د پریکړو تاریخچه",reason:"غوښتونکي ته دلیل (اړین)",confirm:"د تایید لپاره د کلینیک ښکاره نوم ولیکئ",evidence:"د کلینیک معلومات او جواز مې په خپلواکه توګه وکتل.",approve:"تایید",reject:"رد",requestInfo:"نور معلومات غوښتل",decision:"د کتنې پریکړه",submit:"پریکړه ثبت کړئ",cancel:"جزیات بند کړئ",success:"پریکړه ثبت شوه.",warning:"اسناد یوازې په خوندي چاپېریال کې ښکته کړئ؛ نامعلوم اسناد مه پرانیزئ. د فایل نښه کتل د بدافزار پلټنه نه ده.",locked:"یوازې سپارل شوې غوښتنه د کتنې وړ ده.",legalName:"قانوني نوم",displayName:"ښکاره نوم",clinicType:"د کلینیک ډول",country:"هېواد",province:"ولایت",city:"ښار",district:"ناحیه",address:"پته",phone:"تلیفون",email:"د کلینیک برېښنالیک",licenseNumber:"د جواز شمېره",plannedDentistCount:"پلان شوي ډاکټران",solo:"انفرادي معاینه خانه",office:"د غاښونو کلینیک",specialty:"تخصصي کلینیک",total:"غوښتنې",submittedDate:"سپارل شوی",current:"اوسني معلومات",reviewOnly:"یوازې د کتنې لپاره؛ کلینیکي تولید جلا تایید غواړي."}
} as const;
class ReviewError extends Error{constructor(public status:number){super("REVIEW_FAILED")}}
async function request<T>(path:string,method="GET",body?:unknown,signal?:AbortSignal):Promise<T>{
 const r=await fetch(API+ROOT+path,{method,credentials:"include",cache:"no-store",signal,headers:body===undefined?{}:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
 if(!r.ok)throw new ReviewError(r.status);return r.json() as Promise<T>;
}
export default function OwnershipReview(){
 const {locale}=usePreferences(),lang=(locale in words?locale:"en") as Locale,t=words[lang],rtl=lang!=="en";
 const [state,setState]=useState("submitted"),[draft,setDraft]=useState(""),[q,setQ]=useState(""),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0);
 const [queue,setQueue]=useState<Queue|null>(null),[queueLoading,setQueueLoading]=useState(true),[queueError,setQueueError]=useState(false);
 const [selected,setSelected]=useState(""),[detail,setDetail]=useState<Detail|null>(null),[detailLoading,setDetailLoading]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[decision,setDecision]=useState<Decision>("needs_info"),[reason,setReason]=useState(""),[confirmation,setConfirmation]=useState(""),[checked,setChecked]=useState(false);
 const generation=useRef(0),alive=useRef(true),downloadController=useRef<AbortController|null>(null);
 const status=(v:string)=>states.includes(v as typeof states[number])?t[v as typeof states[number]]:v;
 const label=(v:Decision)=>v==="approve"?t.approve:v==="reject"?t.reject:t.requestInfo;
 const date=(v:string)=>v?new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kabul"}).format(new Date(v)):"—";
 const reset=useCallback(()=>{setReason("");setConfirmation("");setChecked(false);setDecision("needs_info");setError("")},[]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;downloadController.current?.abort()}},[]);
 useEffect(()=>{const c=new AbortController();setQueueLoading(true);setQueueError(false);
  void request<Queue>("?"+new URLSearchParams({state,q,page:String(page)}),"GET",undefined,c.signal).then(x=>{if(!c.signal.aborted)setQueue(x)}).catch(()=>{if(!c.signal.aborted){setQueue(null);setQueueError(true)}}).finally(()=>{if(!c.signal.aborted)setQueueLoading(false)});
  return()=>c.abort();
 },[state,q,page,refresh]);
 useEffect(()=>{const c=new AbortController();generation.current++;downloadController.current?.abort();setDetail(null);reset();
  if(!selected){setDetailLoading(false);return}
  setDetailLoading(true);
  void request<Detail>("/"+selected,"GET",undefined,c.signal).then(x=>{if(!c.signal.aborted)setDetail(x)}).catch(()=>{if(!c.signal.aborted)setError("error")}).finally(()=>{if(!c.signal.aborted)setDetailLoading(false)});
  return()=>c.abort();
 },[selected,refresh,reset]);
 async function submit(){
  const a=detail?.application;if(!a||busy||!a.canReview)return;
  const n=generation.current;setBusy(true);setError("");setNotice("");
  try{await request("/"+a.id+"/review","POST",{revision:a.revision,decision,reason,confirmation,evidenceChecked:checked});
   if(!alive.current||generation.current!==n)return;
   setNotice(t.success);setRefresh(v=>v+1);window.dispatchEvent(new CustomEvent("admin-notices-changed"));
  }catch(e){if(alive.current&&generation.current===n)setError(e instanceof ReviewError&&e.status===409?"conflict":"error")}
  finally{if(alive.current)setBusy(false)}
 }
 async function download(doc:Detail["documents"][number]){
  if(!detail||busy)return;const n=generation.current,controller=new AbortController();downloadController.current=controller;
  setBusy(true);setError("");
  try{const r=await fetch(API+ROOT+"/"+detail.application.id+"/evidence/"+doc.id,{credentials:"include",cache:"no-store",signal:controller.signal});
   if(!r.ok||r.headers.get("content-type")?.split(";")[0]!=="application/octet-stream")throw new ReviewError(r.status);
   const blob=await r.blob();if(blob.size!==doc.sizeBytes||blob.size>2097152)throw Error("INVALID_EVIDENCE");
   if(!alive.current||generation.current!==n||controller.signal.aborted)return;
   const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=doc.fileName.replace(/[^a-zA-Z0-9._ -]/g,"_")||"license";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch{if(alive.current&&generation.current===n&&!controller.signal.aborted)setError("error")}
  finally{if(alive.current)setBusy(false)}
 }
 const a=detail?.application;
 return <main className="own-review" dir={rtl?"rtl":"ltr"}>
  <header className="own-hero"><div><h1>{t.title}</h1><p>{t.intro}</p><small>{t.reviewOnly}</small></div><button className="btn btn-secondary" disabled={busy} onClick={()=>setRefresh(v=>v+1)}>{t.refresh}</button></header>
  <section className="own-counts">{states.map(v=><button key={v} type="button" className={state===v?"active":""} aria-pressed={state===v} disabled={busy} onClick={()=>{setState(v);setPage(1)}}><span>{status(v)}</span><strong>{queue?.counts.find(x=>x.state===v)?.total??0}</strong></button>)}</section>
  <div className="own-grid">
   <section className="own-panel"><form className="own-tools" onSubmit={e=>{e.preventDefault();setQ(draft.trim());setPage(1)}}>
    <input aria-label={t.search} type="search" placeholder={t.search} value={draft} maxLength={100} onChange={e=>setDraft(e.target.value)} disabled={busy}/>
    <select aria-label={t.total} value={state} disabled={busy} onChange={e=>{setState(e.target.value);setPage(1)}}><option value="all">{t.all}</option>{states.map(v=><option key={v} value={v}>{status(v)}</option>)}</select><button className="btn btn-primary" disabled={busy}>{t.search}</button>
   </form>
   {queueLoading?<p role="status">{t.loading}</p>:queueError?<p role="alert">{t.error}</p>:!queue?.applications.length?<p>{t.empty}</p>:<div className="own-list">{queue.applications.map(row=><button type="button" key={row.id} aria-pressed={selected===row.id} className={selected===row.id?"selected":""} disabled={busy} onClick={()=>{setNotice("");setSelected(row.id)}}><strong>{row.displayName}</strong><span>{row.city} · {row.province}</span><small>{status(row.state)} · {date(row.submittedAt)}</small></button>)}</div>}
   <div className="own-actions"><button className="btn btn-secondary" disabled={busy||queueLoading||page<=1} onClick={()=>setPage(v=>v-1)}>{t.previous}</button><span>{page} / {Math.max(1,Math.ceil((queue?.total||0)/20))}</span><button className="btn btn-secondary" disabled={busy||queueLoading||!queue||page*20>=queue.total} onClick={()=>setPage(v=>v+1)}>{t.next}</button></div>
   </section>
   <section className="own-panel" aria-busy={detailLoading||busy}>
    {notice&&<p role="status" className="own-success">{notice}</p>}
    {error&&<p role="alert" className="own-error">{error==="conflict"?t.conflict:t.error}</p>}
    {detailLoading?<p role="status">{t.loading}</p>:!detail||!a?<p>{t.select}</p>:<>
     <div className="own-actions"><h2>{a.details.displayName}</h2><button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>{setSelected("");setNotice("")}}>{t.cancel}</button></div>
     <p className="own-status">{status(a.state)} · {t.submittedDate}: {date(a.submittedAt)}</p>
     <h3>{t.applicant}</h3><p dir="auto">{a.applicantName} · <bdi>{a.applicantEmail}</bdi></p><p>{a.applicantVerified?t.verified:t.unverified}</p>
     <h3>{t.details}</h3><dl className="own-details">{fields.map(k=><div key={k}><dt>{t[k]}</dt><dd dir="auto">{k==="clinicType"&&["solo","office","specialty"].includes(a.details[k])?t[a.details[k] as "solo"|"office"|"specialty"]:k==="country"?a.details.country||"AF":a.details[k]||"—"}</dd></div>)}</dl>
     <h3>{t.documents}</h3><p className="own-note">{t.warning}</p>
     {detail.documents.map(doc=><div className="own-document" key={doc.id}><div><strong dir="auto">{doc.fileName}</strong><small>{doc.mime} · {Math.ceil(doc.sizeBytes/1024)} KB</small></div><button type="button" className="btn btn-secondary" disabled={busy||!doc.available} onClick={()=>void download(doc)}>{doc.available?t.download:t.unavailable}</button></div>)}
     <h3>{t.history}</h3>{detail.reviews.map(r=><article key={r.revision} className="own-history"><strong>{label(r.decision)} · {date(r.createdAt)}</strong><p dir="auto">{r.reason}</p><small dir="auto">{r.reviewerName} · #{r.revision}</small></article>)}
     {a.canReview?<form className="own-decision" onSubmit={e=>{e.preventDefault();void submit()}}>
      <h3>{t.decision}</h3><div className="own-actions">{(["approve","needs_info","reject"] as const).map(v=><button type="button" className={"btn "+(decision===v?"btn-primary":"btn-secondary")} aria-pressed={decision===v} disabled={busy||v==="approve"&&(a.details.country||"AF")!=="AF"} onClick={()=>{setDecision(v);setChecked(false)}} key={v}>{label(v)}</button>)}</div>
      <label>{t.reason}<textarea required minLength={5} maxLength={1000} rows={4} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
      <label>{t.confirm}<input required value={confirmation} maxLength={100} disabled={busy} onChange={e=>setConfirmation(e.target.value)}/></label>
      {(a.details.country||"AF")!=="AF"&&<p role="status">{locale==="en"?"International activation is not yet available.":locale==="ps-AF"?"نړیوال فعالول لا شوني نه دي.":"فعال‌سازی بین‌المللی هنوز در دسترس نیست."}</p>}
      {decision==="approve"&&<label className="own-check"><input type="checkbox" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/>{t.evidence}</label>}
      <button type="submit" className="btn btn-primary" disabled={busy||reason.trim().length<5||confirmation.trim()!==a.details.displayName||(decision==="approve"&&(!checked||!a.applicantVerified||(a.details.country||"AF")!=="AF"))}>{t.submit}</button>
     </form>:<p>{t.locked}</p>}
    </>}
   </section>
  </div>
 </main>
}
