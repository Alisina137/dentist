import React,{useEffect,useState} from "react";
import {Text,View,Pressable,AppState} from "react-native";
import type {Phase20Request} from "./native-clinic-phase20";
type Locale="en"|"fa-AF"|"ps-AF";
type Tasks={candidates:{membershipId:string;name:string}[];tasks:{membershipId:string;revokedAt:string|null}[];canAssign:boolean};
const words={en:{title:"Assigned dental assistants",assign:"Assign",remove:"Remove",empty:"No active assistants",error:"Assignment request failed. Refresh to retry.",refresh:"Refresh",loading:"Loading…"},"fa-AF":{title:"دستیاران تعیین‌شده",assign:"تعیین",remove:"حذف",empty:"دستیار فعال موجود نیست",error:"درخواست ناموفق بود.",refresh:"تازه‌سازی",loading:"در حال بارگذاری…"},"ps-AF":{title:"ټاکل شوي مرستیالان",assign:"ټاکل",remove:"لرې کول",empty:"فعال مرستیال نشته",error:"غوښتنه ناکامه شوه.",refresh:"تازه کول",loading:"بارېږي…"}};
export function NativeAssistantAssignments({clinicId,appointmentId,locale,request}:{clinicId:string;appointmentId:string;locale:Locale;request:Phase20Request}){
 const t=words[locale],path="/v1/appointments/clinics/"+encodeURIComponent(clinicId)+"/appointments/"+encodeURIComponent(appointmentId)+"/assistant-tasks";
 const [data,setData]=useState<Tasks|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false),[revision,reload]=useState(0),[foreground,setForeground]=useState(AppState.currentState==="active");
 useEffect(()=>{const sub=AppState.addEventListener("change",s=>{setForeground(s==="active");if(s!=="active")setData(null);else reload(n=>n+1)});return()=>sub.remove()},[]);
 useEffect(()=>{if(!foreground)return;const c=new AbortController();setData(null);setError(false);void request<Tasks>(path,"GET",undefined,c.signal).then(r=>{if(!c.signal.aborted)setData(r)}).catch(()=>{if(!c.signal.aborted)setError(true)});return()=>c.abort()},[path,request,revision,foreground]);
 async function change(mid:string,assigned:boolean){if(busy||!foreground)return;setBusy(true);try{await request(path+"/"+encodeURIComponent(mid),"PUT",{assigned});reload(n=>n+1)}catch{setError(true)}finally{setBusy(false)}}
 if(!foreground)return null;
 const btn=(title:string,fn:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled} onPress={fn} style={{padding:9,borderWidth:1,borderColor:"#aabccc",borderRadius:8,opacity:disabled?.5:1}}><Text style={{color:"#17669c"}}>{title}</Text></Pressable>;
 return <View style={{gap:10,borderTopWidth:1,borderColor:"#dce5eb",paddingTop:12}}><Text style={{fontWeight:"600",fontSize:15}}>{t.title}</Text>{error&&<><Text accessibilityRole="alert">{t.error}</Text>{btn(t.refresh,()=>reload(n=>n+1),busy)}</>}{!data?<Text>{t.loading}</Text>:!data.candidates.length?<Text>{t.empty}</Text>:data.candidates.map(m=>{const assigned=data.tasks.some(x=>x.membershipId===m.membershipId&&!x.revokedAt);return <View key={m.membershipId} style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}><Text style={{flex:1}}>{m.name}</Text>{btn(assigned?t.remove:t.assign,()=>void change(m.membershipId,!assigned),busy||!assigned&&!data.canAssign)}</View>})}</View>
}
