const path=require("node:path");
const {getDefaultConfig}=require("expo/metro-config");
const {mobileTarget}=require("./mobile-target.cjs");
const config=getDefaultConfig(__dirname),target=mobileTarget();
const root=path.resolve(__dirname,"index.js");
const entry=path.resolve(__dirname,target==="clinic"?"ClinicApp.tsx":"App.tsx");
const original=config.resolver.resolveRequest;
config.resolver.resolveRequest=(context,moduleName,platform)=>{
 if(path.resolve(context.originModulePath)===root&&moduleName==="./App")return {type:"sourceFile",filePath:entry};
 return original?original(context,moduleName,platform):context.resolveRequest(context,moduleName,platform);
};
module.exports=config;
