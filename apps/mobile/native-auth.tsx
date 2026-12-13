import React,{createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {AppState} from "react-native";
import * as SecureStore from "expo-secure-store";
import {ApiError} from "./api-error";
import {nativeApiHeaders,nativeJsonResponse} from "./api-transport";
import {safeNativeApiPath} from "./native-safe-path";
import {nativeSessionVisibilityAction} from "./native-session-lifecycle";
import {authToken,challengeValid,isFullMfaResponse,mfaBody,mfaEndpoint,
 nativeMfaRequest,parseMfaRedirect,type NativeMfaMethod,type PendingMfa}
 from "./native-clinic-mfa";
export {ApiError} from "./api-error";

/**
 * Session token is an opaque Better Auth bearer session, stored only in
 * iOS Keychain/Android Keystore-backed SecureStore. Never in unencrypted storage.
 * Every private API call checks the session on the server (PH14/PH15 rules).
 */
declare const process:{readonly env:{readonly EXPO_PUBLIC_API_URL?:string;readonly EXPO_PUBLIC_PATIENT_WEB_URL?:string}};
const API=(process.env.EXPO_PUBLIC_API_URL||"").trim().replace(/\/+$/,"");
const WEB=(process.env.EXPO_PUBLIC_PATIENT_WEB_URL||"").trim().replace(/\/+$/,"");
const TOKEN_KEY="dandanlink_native_session_v1";
export type NativeAccount={
 registered:boolean;
 user:{id:string;name:string;email:string;emailVerified:boolean;locale:string;calendar:string};
 profile:null|{preferredName:string;phone:string|null;city:string;revision:number};
 onboarding:{termsVersion:string;privacyVersion:string;requiresAdultAttestation:boolean};
};

type HttpMethod="GET"|"POST"|"PUT"|"DELETE";
type AccountContext={
 account:NativeAccount|null;loading:boolean;onlineError:string|null;tokenPresent:boolean;
 mfaPending:PendingMfa|null;
 verifyMfa:(method:NativeMfaMethod,code:string)=>Promise<void>;
 cancelMfa:()=>Promise<void>;
 signIn:(email:string,password:string)=>Promise<void>;
 signUp:(name:string,email:string,password:string)=>Promise<void>;
 requestPasswordReset:(email:string)=>Promise<void>;
 resendVerification:(email:string)=>Promise<void>;
 signOut:()=>Promise<void>;
 switchWorkspace:()=>Promise<void>;
 refresh:()=>Promise<void>;
 request:<T>(path:string,method?:HttpMethod,body?:unknown)=>Promise<T>;
};
const AuthContext=createContext<AccountContext|null>(null);
let pendingSequence=0;
export function uniqueActionKey(){
 // Not a secret; the server scopes the key to the verified patient account.
 // Use high-resolution and monotonic process sequence to prevent accidental replay.
 pendingSequence+=1;
 const micros=typeof performance!=="undefined"?Math.round(performance.now()*1000):0;
 return "native-"+Date.now().toString(36)+"-"+micros.toString(36)+"-"+pendingSequence.toString(36);
}
async function requestRaw<T>(path:string,method:HttpMethod="GET",body?:unknown,token?:string|null){
 if(!safeNativeApiPath(path))throw new ApiError(0,"INVALID_API_PATH");
 if(!API)throw new ApiError(0,"API_NOT_CONFIGURED");
 if(!/^https:\/\//i.test(API) && !__DEV__)throw new ApiError(0,"HTTPS_REQUIRED");
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await fetch(API+path,{
   method,signal:controller.signal,cache:"no-store",
   headers:{
    ...nativeApiHeaders(API,"patient-mobile"),
    ...(body!==undefined?{"Content-Type":"application/json"}:{}),
    ...(token?{"Authorization":"Bearer "+token}:{})
   },
   ...(body!==undefined?{body:JSON.stringify(body)}:{})
  });
  const data=await nativeJsonResponse<T>(response);
  return {data,headers:response.headers};
 }catch(error){
  if(error instanceof ApiError)throw error;
  throw new ApiError(0,"NETWORK_UNAVAILABLE");
 }finally{clearTimeout(timer)}
}
async function accountFor(value:string):Promise<NativeAccount>{
 try{
  return (await requestRaw<NativeAccount>("/v1/patients/me","GET",undefined,value)).data;
 }catch(err){
  if(!(err instanceof ApiError&&err.status===403&&err.code==="PATIENT_ONBOARDING_REQUIRED"))
   throw err;
  const session=await requestRaw<{user:{id:string;name:string;email:string;emailVerified:boolean}|null}>(
   "/api/auth/get-session","GET",undefined,value);
  const user=session.data?.user;
  if(!user?.emailVerified)throw new ApiError(403,"EMAIL_VERIFICATION_REQUIRED");
  return {registered:false,user:{...user,locale:"fa-AF",calendar:"solar_hijri"},
   profile:null,onboarding:{termsVersion:"",privacyVersion:"",requiresAdultAttestation:true}};
 }
}
export function NativeAuthProvider({children}:{children:ReactNode}){
 const [account,setAccount]=useState<NativeAccount|null>(null);
 const [token,setToken]=useState<string|null>(null);
 const [loading,setLoading]=useState(true);
 const [onlineError,setOnlineError]=useState<string|null>(null);
 const [mfaPending,setMfaPending]=useState<PendingMfa|null>(null);
 // All async auth responses are checked against the active session generation.
 // A delayed restore, refresh or 401 must never revive or revoke another user.
 const sessionGeneration=useRef(0);
 const activeToken=useRef<string|null>(null);
 const appState=useRef(AppState.currentState);
 const clear=useCallback(async(requireDeviceWipe=false)=>{
  sessionGeneration.current++;
  activeToken.current=null;
  setToken(null);setAccount(null);setOnlineError(null);setLoading(false);
  setMfaPending(null);
  // Memory is hidden first, but a failed Keychain/Keystore deletion must not
  // be silently treated as a completed logout or account switch. Otherwise a
  // previous patient could reappear after the application restarts.
  try{await SecureStore.deleteItemAsync(TOKEN_KEY);}
  catch{
   setOnlineError("SECURE_STORAGE_UNAVAILABLE");
   if(requireDeviceWipe)throw new ApiError(0,"SECURE_STORAGE_UNAVAILABLE");
  }
 },[]);
 const validate=useCallback(async(value:string)=>{
  const revision=sessionGeneration.current;
  try{
   const current=await requestRaw<{user:{emailVerified:boolean}|null}>(
    "/api/auth/get-session","GET",undefined,value);
   if(!current.data?.user?.emailVerified){
    if(sessionGeneration.current===revision){
     await clear();setOnlineError("EMAIL_VERIFICATION_OR_SESSION_REQUIRED");
    }
    return;
   }
   const profile=await accountFor(value);
   if(sessionGeneration.current!==revision)return;
   activeToken.current=value;setToken(value);setAccount(profile);setOnlineError(null);
  }catch(err){
   if(sessionGeneration.current!==revision)return;
   if(err instanceof ApiError&&(err.status===401||err.status===403)){
    await clear();setOnlineError(err.code);
   }else{
    setAccount(null);setOnlineError(err instanceof ApiError?err.code:"NETWORK_UNAVAILABLE");
   }
  }
 },[clear]);
 const refresh=useCallback(async()=>{
  const revision=sessionGeneration.current;
  const saved=activeToken.current||await SecureStore.getItemAsync(TOKEN_KEY).catch(()=>null);
  if(revision!==sessionGeneration.current)return;
  if(saved)await validate(saved);
  else{setAccount(null);setOnlineError(null)}
 },[validate]);
 // Privacy boundary: immediately hide rendered account/family/records when
 // leaving the app. On foreground, never reuse a cached auth status. Re-query
 // Better Auth and the patient profile from the server before remounting.
 useEffect(()=>{
  const sub=AppState.addEventListener("change",state=>{
   const action=nativeSessionVisibilityAction(appState.current,state,
    Boolean(activeToken.current));
   appState.current=state;
   if(action==="hide"){
    sessionGeneration.current++;
    setAccount(null);setOnlineError(null);setLoading(true);
   }else if(action==="revalidate"){
    const revision=sessionGeneration.current;
    setAccount(null);setOnlineError(null);setLoading(true);
    void refresh().finally(()=>{
     if(sessionGeneration.current===revision)setLoading(false);
    });
   }
  });
  return()=>sub.remove();
 },[refresh]);

 useEffect(()=>{
  let live=true;
  void SecureStore.getItemAsync(TOKEN_KEY).then(async saved=>{
   if(!live)return;
   if(saved)await validate(saved);
  }).catch(()=>{if(live)setOnlineError("SECURE_STORAGE_UNAVAILABLE")})
   .finally(()=>{if(live)setLoading(false)});
  return()=>{live=false};
 },[validate]);
 const request=useCallback(async<T,>(path:string,method:HttpMethod="GET",body?:unknown):Promise<T>=>{
  const currentToken=activeToken.current;
  if(!currentToken)throw new ApiError(401,"AUTH_REQUIRED");
  const revision=sessionGeneration.current;
  try{
   const data=(await requestRaw<T>(path,method,body,currentToken)).data;
   if(sessionGeneration.current!==revision||activeToken.current!==currentToken)
    throw new ApiError(401,"SESSION_CHANGED");
   return data;
  }catch(err){
   if(err instanceof ApiError&&err.status===401&&err.code!=="SESSION_CHANGED"&&
      sessionGeneration.current===revision&&activeToken.current===currentToken)
    await clear();
   throw err;
  }
 },[clear]);
 const activateBearer=useCallback(async(newToken:string,revision:number)=>{
  if(sessionGeneration.current!==revision)throw new ApiError(401,"SESSION_CHANGED");
  // A 2FA response is not the final account permission grant. Revalidate
  // the signed session and patient onboarding/profile on the server.
  setLoading(true);
  try{
   const session=await requestRaw<{user:{emailVerified:boolean}|null}>(
    "/api/auth/get-session","GET",undefined,newToken);
   if(!session.data?.user?.emailVerified)
    throw new ApiError(403,"EMAIL_VERIFICATION_OR_SESSION_REQUIRED");
   const profile=await accountFor(newToken);
   if(sessionGeneration.current!==revision)throw new ApiError(401,"SESSION_CHANGED");
   await SecureStore.setItemAsync(TOKEN_KEY,newToken);
   if(sessionGeneration.current!==revision){
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(()=>{});
    throw new ApiError(401,"SESSION_CHANGED");
   }
   activeToken.current=newToken;setToken(newToken);setAccount(profile);
   setOnlineError(null);setMfaPending(null);
  }catch(e){
   if(sessionGeneration.current===revision)await clear();
   throw e;
  }finally{if(sessionGeneration.current===revision)setLoading(false)}
 },[clear]);
 const signIn=useCallback(async(email:string,password:string)=>{
  // A different person must never inherit the previously validated account.
  await clear(true);
  const revision=sessionGeneration.current;
  const response=await nativeMfaRequest<unknown>(
   API,"/api/auth/sign-in/email",{email:email.trim().toLowerCase(),
    password,rememberMe:false},undefined,"patient-mobile");
  if(sessionGeneration.current!==revision)throw new ApiError(401,"SESSION_CHANGED");
  const pending=parseMfaRedirect(response.data);
  if(pending){setMfaPending(pending);return}
  if(response.data&&typeof response.data==="object"&&
   "twoFactorRedirect" in response.data&&
   (response.data as {twoFactorRedirect?:unknown}).twoFactorRedirect===true)
   throw new ApiError(403,"INVALID_MFA_CHALLENGE");
  const newToken=authToken(response.headers);
  if(!newToken)throw new ApiError(500,"SECURE_SESSION_NOT_RETURNED");
  await activateBearer(newToken,revision);
 },[clear,activateBearer]);
 const verifyMfa=useCallback(async(method:NativeMfaMethod,code:string)=>{
  const challenge=mfaPending,revision=sessionGeneration.current;
  if(!challengeValid(challenge))throw new ApiError(401,"MFA_CHALLENGE_EXPIRED");
  const verified=await nativeMfaRequest<unknown>(
   API,mfaEndpoint(method),mfaBody(method,code),undefined,"patient-mobile");
  if(sessionGeneration.current!==revision)throw new ApiError(401,"SESSION_CHANGED");
  if(!challengeValid(challenge))throw new ApiError(401,"MFA_CHALLENGE_EXPIRED");
  if(!isFullMfaResponse(verified.data))throw new ApiError(502,"MFA_RESPONSE_UNVERIFIED");
  const signed=authToken(verified.headers);
  if(!signed)throw new ApiError(502,"MFA_SESSION_TOKEN_MISSING");
  await activateBearer(signed,revision);
 },[mfaPending,activateBearer]);
 const cancelMfa=useCallback(async()=>{await clear()},[clear]);
 const signUp=useCallback(async(name:string,email:string,password:string)=>{
  const result=await requestRaw<{user?:{id?:string;email?:string};token?:string|null}>(
   "/api/auth/sign-up/email","POST",{name:name.trim(),
   email:email.trim().toLowerCase(),password});
  // No account is created merely because a tunnel returned HTTP 200.
  // Verify Better Auth's structured signup response before claiming success.
  if(!result.data?.user?.id||!result.data.user.email)
   throw new ApiError(502,"SIGNUP_RESPONSE_INVALID");
 },[]);
 const requestPasswordReset=useCallback(async(email:string)=>{
  if(!WEB||(!__DEV__&&!/^https:\/\//i.test(WEB)))
   throw new ApiError(0,"PATIENT_WEB_REQUIRED");
  await requestRaw("/api/auth/request-password-reset","POST",{
   email:email.trim().toLowerCase(),redirectTo:WEB+"/reset-password"});
 },[]);
 const resendVerification=useCallback(async(email:string)=>{
  await requestRaw("/api/auth/send-verification-email","POST",{
   email:email.trim().toLowerCase(),
   ...(WEB?{callbackURL:WEB+"/verify"}:{})
  });
 },[]);
 const signOut=useCallback(async()=>{
  const oldToken=activeToken.current;
  // Private screens must disappear immediately, even if server sign-out times out.
  await clear(true);
  if(oldToken){
   try{await requestRaw("/api/auth/sign-out","POST",{},oldToken)}
   catch{throw new ApiError(0,"LOCAL_SIGN_OUT_ONLY")}
  }
 },[clear]);
 const switchWorkspace=useCallback(async()=>{
  // Switching workspaces MUST NOT wait on a potentially offline server logout.
  // First remove the bearer from local secure storage and unmount private
  // screens; then best-effort revoke the server session in the background.
  const oldToken=activeToken.current;
  await clear(true);
  // Do not block the switch waiting for a remote logout while offline.
  // Device deletion already succeeded or the switch has thrown closed.
  if(oldToken)void requestRaw("/api/auth/sign-out","POST",{},oldToken).catch(()=>{});
 },[clear]);

 const value=useMemo(()=>({account,loading,onlineError,tokenPresent:!!token,
  mfaPending,verifyMfa,cancelMfa,
  signIn,signUp,requestPasswordReset,resendVerification,signOut,switchWorkspace,refresh,request}),
  [account,loading,onlineError,token,mfaPending,verifyMfa,cancelMfa,
   signIn,signUp,requestPasswordReset,resendVerification,signOut,switchWorkspace,refresh,request]);
 return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useNativeAuth(){
 const ctx=useContext(AuthContext);
 if(!ctx)throw new Error("Wrap native views in NativeAuthProvider");
 return ctx;
}
