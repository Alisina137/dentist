import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {inflateSync} from "node:zlib";
const require=createRequire(import.meta.url),{variantConfig}=require("../apps/mobile/mobile-target.cjs");
function checkPng(path,alpha){
 const b=readFileSync(new URL("../apps/mobile/"+path.replace(/^\.\//,""),import.meta.url));
 assert.equal(b.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
 assert.equal(b.readUInt32BE(16),1024);assert.equal(b.readUInt32BE(20),1024);
 assert.equal(b[24],8);assert.equal(b[25],alpha?6:2);
 const chunks=[];let at=8;while(at<b.length){let n=b.readUInt32BE(at),kind=b.toString("ascii",at+4,at+8);if(kind==="IDAT")chunks.push(b.subarray(at+8,at+8+n));at+=12+n}
 const decoded=inflateSync(Buffer.concat(chunks));assert.equal(decoded.length,1024*(1+1024*(alpha?4:3)));
 if(alpha){assert.equal(decoded[4],0);assert.ok(decoded.some((v,i)=>i%4097===0?false:v===255))}
 return b;
}
test("Phase46 branding: independent 1024px launcher and adaptive icons",()=>{
 const icons=[];
 for(const target of ["clinic","patient"]){
  for(const review of ["0","1"]){
   const c=variantConfig({}, {DANDANLINK_MOBILE_TARGET:target,DANDANLINK_ANDROID_REVIEW:review});
   assert.equal(c.icon,"./assets/"+target+"-icon.png");assert.equal(c.android.icon,c.icon);
   icons.push(checkPng(c.icon,false));checkPng(c.android.adaptiveIcon.foregroundImage,true);
   assert.equal(c.android.package,"com.dandanlink."+target+(review==="1"?".review":""));
  }
 }
 assert.notDeepEqual(icons[0],icons[2]);
});
test("Phase46 branding: in-app headers use the matching native identity",()=>{
 for(const [file,target] of [["App.tsx","patient"],["native-clinic.tsx","clinic"]]){
  const source=readFileSync(new URL("../apps/mobile/"+file,import.meta.url),"utf8");
  assert.ok(source.includes('require("./assets/'+target+'-icon.png")'));
 }
});
