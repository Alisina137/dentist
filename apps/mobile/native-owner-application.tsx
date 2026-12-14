import React,{useCallback,useEffect,useRef,useState} from "react";
import {Modal,ScrollView,Pressable,Text,TextInput,View,StyleSheet} from "react-native";
import {pickClinicEvidence,evidenceBase64,discardEvidence} from "./native-clinic-evidence";
import {activationText,blankOwnerDetails,ownerFields,ownerText,ownerState,type OwnerDetails,type OwnerApplication,type OwnerView,type OwnerLocale} from "./owner-application-model";
import {countryOptions,provinceOptions,countryLabel,provinceLabel,locationCopy} from "./owner-location-catalog";
type Method="GET"|"POST"|"PUT"|"DELETE";
type Request=<T>(path:string,method?:Method,body?:unknown)=>Promise<T>;
const root="/v1/owner-applications";
function LocationSelect({label,value,options,disabled,locale,onChange}:{label:string;value:string;options:{value:string;label:string}[];disabled:boolean;locale:OwnerLocale;onChange:(value:string)=>void}){
 const [open,setOpen]=useState(false),[q,setQ]=useState("");const copy=locationCopy[locale],rtl=locale!=="en";
 const shown=options.filter(x=>(x.label+" "+x.value).toLowerCase().includes(q.trim().toLowerCase()));
 return <><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled,expanded:open}} disabled={disabled} onPress={()=>{setQ("");setOpen(true)}} style={[s.input,{justifyContent:"center"}]}><Text style={{color:"#102940",textAlign:rtl?"right":"left"}}>{options.find(x=>x.value===value)?.label||value||copy.choose}  ▾</Text></Pressable>
 <Modal visible={open&&!disabled} transparent animationType="none" onRequestClose={()=>setOpen(false)}>
 <View style={{flex:1,justifyContent:"center",padding:20,backgroundColor:"#0006"}}><View style={{maxHeight:"80%",backgroundColor:"#fff",borderRadius:12,padding:14,gap:10}}>
 <Text style={[s.title,{textAlign:rtl?"right":"left"}]}>{label}</Text><TextInput autoCorrect={false} accessibilityLabel={copy.search} placeholder={copy.search} value={q} onChangeText={setQ} style={s.input}/>
 <ScrollView keyboardShouldPersistTaps="handled">{shown.map(x=><Pressable key={x.value} accessibilityRole="radio" accessibilityState={{checked:x.value===value}} onPress={()=>{onChange(x.value);setOpen(false)}} style={{minHeight:44,padding:12,backgroundColor:x.value===value?"#d9edf9":"#fff"}}><Text style={{textAlign:rtl?"right":"left",color:"#102940"}}>{x.label}</Text></Pressable>)}</ScrollView>
 <Pressable accessibilityRole="button" onPress={()=>setOpen(false)} style={s.button}><Text style={s.buttonText}>{copy.close}</Text></Pressable>
 </View></View></Modal></>}
export function NativeOwnerApplication({locale,request,onOpenClinic}:{locale:OwnerLocale;request:Request;onOpenClinic?:(clinicId:string)=>Promise<void>}){
 const t=ownerText[locale],rtl=locale!=="en",align=rtl?"right":"left";
 const [data,setData]=useState<OwnerView|null>(null),[form,setForm]=useState<OwnerDetails>({...blankOwnerDetails}),[dirty,setDirty]=useState(false),[attested,setAttested]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState(false),[notice,setNotice]=useState("");
 const gen=useRef(0);
 const [plan,setPlan]=useState(""),[accepted,setAccepted]=useState(false);
 const at=activationText[locale],location=locationCopy[locale];
 const country=form.country||"AF";
 const countryChoices=React.useMemo(()=>countryOptions(locale),[locale]),provinceChoices=React.useMemo(()=>provinceOptions(locale),[locale]);
 const changeCountry=(value:string)=>{setForm(old=>({...old,country:value,province:"",city:"",district:""}));setDirty(true)};
 const load=useCallback(async()=>{const n=++gen.current;setBusy(true);setError(false);try{
  const list=await request<{applications:OwnerApplication[]}>(root);
  const first=list.applications.find(x=>["draft","submitted","needs_info","approved_pending_plan"].includes(x.state))||list.applications[0];
  const next=first?await request<OwnerView>(root+"/"+first.id):null;
  if(n!==gen.current)return;setData(next);setForm({...blankOwnerDetails,...next?.application.details});setDirty(false);setAttested(false);setPlan("");setAccepted(false);
 }catch{if(n===gen.current){setError(true);setData(null)}}finally{if(n===gen.current)setBusy(false)}},[request]);
 useEffect(()=>{void load();return()=>{gen.current++}},[load]);
 const a=data?.application,editable=a?.state==="draft"||a?.state==="needs_info";
 async function act(work:()=>Promise<unknown>,message=""){const n=++gen.current;setBusy(true);setError(false);setNotice("");try{await work();if(n!==gen.current)return;await load();setNotice(message)}catch{if(n===gen.current){setError(true);setBusy(false)}}}
 const button=(label:string,onPress:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,disabled&&s.disabled]}><Text style={s.buttonText}>{label}</Text></Pressable>;
 const line=(value:string)=><Text style={[s.body,{textAlign:align}]}>{value}</Text>;
 return <View style={s.card}>
 <Text accessibilityRole="header" style={[s.title,{textAlign:align}]}>{t.title}</Text>{line(t.intro)}{line(t.reviewOnly)}
 {busy&&line(t.loading)}{error&&<Text accessibilityRole="alert" style={s.error}>{t.error}</Text>}{notice!==""&&line(notice)}
 {!a&&!busy&&!error&&button(t.create,()=>void act(()=>request(root,"POST",{})))}
 {a&&<>{line(ownerState(locale,a.state))}{line(a.state==="activated"?at.done:t.approval)}
 {a.state==="approved_pending_plan"&&<View style={{gap:10}}><Text style={s.title}>{at.choose}</Text>{line(at.intro)}{!data?.plans?.length?line(at.noPlans):<>{data.plans.map(p=><Pressable key={p.id} accessibilityRole="radio" accessibilityState={{checked:plan===p.id,disabled:busy}} disabled={busy} onPress={()=>{setPlan(p.id);setAccepted(false)}} style={[s.chip,plan===p.id&&s.selected]}>{line(p.label+" · "+at[p.billingPeriod])}{line(at.staff+": "+p.staffLimit+" · "+at.branches+": "+p.branchLimit)}{line(at.noCharge)}</Pressable>)}<Pressable accessibilityRole="checkbox" accessibilityState={{checked:accepted,disabled:busy||!plan}} disabled={busy||!plan} onPress={()=>setAccepted(v=>!v)}>{line((accepted?"☑ ":"☐ ")+at.accept)}</Pressable>{button(at.activate,()=>void act(()=>request(root+"/"+a.id+"/activate","POST",{revision:a.revision,planVersionId:plan,idempotencyKey:a.id+":"+plan,accepted:true}),at.done),busy||!plan||!accepted)}</>}</View>}
 {a.state==="activated"&&data?.activation&&<View style={{gap:8}}>{line(data.activation.clinicName)}{line(data.activation.planLabel+" · "+at[data.activation.billingPeriod])}{line(at.period+": "+new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeZone:"Asia/Kabul"}).format(new Date(data.activation.periodEndsAt)))}{onOpenClinic&&button(at.open,()=>{setError(false);setBusy(true);void onOpenClinic(data.activation!.clinicId).catch(()=>setError(true)).finally(()=>setBusy(false))},busy)}</View>}
 {country!=="AF"&&line(location.international)}
 {ownerFields.filter(k=>k!=="district"||Boolean(form.district)).map(k=><View key={k} style={{gap:5}}><Text style={[s.label,{textAlign:align}]}>{k==="city"?location.city:k==="province"&&country!=="AF"?location.region:t[k]}</Text>{k==="country"?<LocationSelect label={location.country} value={country} options={countryChoices} disabled={!editable||busy} locale={locale} onChange={changeCountry}/>:k==="province"&&country==="AF"?<LocationSelect label={t.province} value={form.province} options={provinceChoices} disabled={!editable||busy} locale={locale} onChange={value=>{setForm(old=>({...old,province:value}));setDirty(true)}}/>:k==="clinicType"?<View style={{flexDirection:rtl?"row-reverse":"row",flexWrap:"wrap",gap:6}}>{(["solo","office","specialty"] as const).map(v=><Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:form[k]===v,disabled:!editable||busy}} disabled={!editable||busy} onPress={()=>{setForm({...form,[k]:v});setDirty(true)}} style={[s.chip,form[k]===v&&s.selected]}><Text>{t[v]}</Text></Pressable>)}</View>:<TextInput accessibilityLabel={t[k]} editable={Boolean(editable&&!busy)} style={[s.input,{textAlign:align}]} value={form[k]} onChangeText={v=>{setForm({...form,[k]:v});setDirty(true)}} maxLength={k==="address"?250:k==="email"?160:120} autoCapitalize={k==="email"?"none":"sentences"}/>}</View>)}
 {editable&&button(t.save,()=>void act(()=>request(root+"/"+a.id,"PUT",{revision:a.revision,details:form}),t.saved),busy)}
 {line(t.license)}{data?.documents.map(d=><View key={d.id} style={{gap:4}}>{line(d.fileName)}{a.state==="draft"&&button(t.remove,()=>void act(()=>request(root+"/"+a.id+"/evidence/"+d.id,"DELETE",{revision:a.revision})),busy||dirty)}</View>)}
 {editable&&<>{button(t.upload,()=>void act(async()=>{const file=await pickClinicEvidence();if(!file)return;try{await request(root+"/"+a.id+"/evidence","POST",{revision:a.revision,fileName:file.name,contentBase64:evidenceBase64(file.bytes)})}finally{discardEvidence(file)}},t.uploaded),busy||dirty)}
 {line(t.required)}<Pressable accessibilityRole="checkbox" accessibilityState={{checked:attested,disabled:busy||dirty}} disabled={busy||dirty} onPress={()=>setAttested(v=>!v)}><Text style={[s.body,{textAlign:align}]}>{attested?"☑":"☐"} {t.attest}</Text></Pressable>
 {button(t.submit,()=>void act(()=>request(root+"/"+a.id+"/submit","POST",{revision:a.revision,attested:true})),busy||dirty||!attested||!data?.documents.length)}</>}
 {!!data?.reviews.length&&<>{line(t.review)}{data.reviews.map((r,i)=><View key={i}>{line(ownerState(locale,r.decision==="approve"?"approved_pending_plan":r.decision==="reject"?"rejected":"needs_info")+": "+r.reason)}</View>)}</>}
 {(a.state==="rejected"||a.state==="activated")&&button(t.create,()=>void act(()=>request(root,"POST",{})),busy)}</>}
 {button(t.refresh,()=>void load(),busy)}
 </View>
}
const s=StyleSheet.create({card:{backgroundColor:"#fff",borderColor:"#dbe4eb",borderWidth:1,borderRadius:15,padding:16,gap:12},title:{fontSize:21,fontWeight:"700",color:"#102940"},body:{fontSize:14,color:"#334155",lineHeight:22},label:{fontSize:14,fontWeight:"600",color:"#102940"},input:{minHeight:46,borderWidth:1,borderColor:"#aebdca",borderRadius:9,paddingHorizontal:12,color:"#102940"},button:{backgroundColor:"#17669c",minHeight:46,borderRadius:9,justifyContent:"center",alignItems:"center",padding:10},buttonText:{color:"#fff",fontWeight:"700",fontSize:15,textAlign:"center"},disabled:{opacity:0.45},chip:{padding:9,borderWidth:1,borderRadius:9,borderColor:"#b8c6d0"},selected:{backgroundColor:"#d9edf9",borderColor:"#17669c"},error:{color:"#a32626",fontSize:14}});
