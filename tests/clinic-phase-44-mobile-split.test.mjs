import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url),{mobileTarget,variantConfig}=require("../apps/mobile/mobile-target.cjs");
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const base=JSON.parse(read("apps/mobile/app.json")).expo;
test("PH44 separate canonical and review identities",()=>{
 for(const name of ["patient","clinic"]){
 const native=variantConfig(base,{DANDANLINK_MOBILE_TARGET:name}),review=variantConfig(base,{DANDANLINK_MOBILE_TARGET:name,DANDANLINK_ANDROID_REVIEW:"1",DANDANLINK_ANDROID_VERSION_CODE:"44"});
 assert.equal(native.android.package,"com.dandanlink."+name);assert.equal(native.ios.bundleIdentifier,"com.dandanlink."+name);
 assert.equal(review.android.package,"com.dandanlink."+name+".review");assert.equal(review.android.versionCode,44);assert.equal(review.extra.reviewOnly,true);
 assert.equal(native.scheme,"dandanlink-"+name);assert.equal(review.extra.mobileTarget,name);
 }
 assert.equal(mobileTarget({}),"patient");assert.throws(()=>mobileTarget({DANDANLINK_MOBILE_TARGET:"combined"}));
});
test("PH44 fixed independent roots and no cross-workspace navigation",()=>{
 const patient=read("apps/mobile/App.tsx"),clinic=read("apps/mobile/ClinicApp.tsx"),shell=read("apps/mobile/native-clinic.tsx"),settings=read("apps/mobile/native-clinic-phase27.tsx");
 assert.match(patient,/<NativeAuthProvider><PatientApp\/><\/NativeAuthProvider>/);assert.doesNotMatch(patient,/WorkspaceRouter|NativeClinicApp|NativeOwnerApplication|onChangeWorkspace/);
 assert.match(clinic,/<NativeClinicApp\/>/);assert.doesNotMatch(clinic,/NativeAuthProvider|WorkspaceRouter/);assert.doesNotMatch(shell+settings,/onChangeWorkspace/);
 assert.match(read("apps/mobile/metro.config.js"),/target==="clinic"\?"ClinicApp.tsx":"App.tsx"/);
 assert.ok(read(".github/workflows/ci.yml").includes("Bundle Expo clinic app for Android and iOS"));
});
