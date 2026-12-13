const targets={
 patient:{name:"DandanLink Patient",slug:"dandanlink-patient",scheme:"dandanlink-patient",identifier:"com.dandanlink.patient"},
 clinic:{name:"DandanLink Clinic",slug:"dandanlink-clinic",scheme:"dandanlink-clinic",identifier:"com.dandanlink.clinic"}
};
function mobileTarget(env=process.env){
 const target=env.DANDANLINK_MOBILE_TARGET||"patient";
 if(!Object.hasOwn(targets,target))throw Error("Invalid DANDANLINK_MOBILE_TARGET");
 return target;
}
function variantConfig(config,env=process.env){
 const target=mobileTarget(env),app=targets[target],review=env.DANDANLINK_ANDROID_REVIEW==="1";
 const suffix=review?".review":"",scheme=app.scheme+(review?"-review":"");
 const versionCode=env.DANDANLINK_ANDROID_VERSION_CODE?Number(env.DANDANLINK_ANDROID_VERSION_CODE):undefined;
 if(versionCode!==undefined&&(!Number.isSafeInteger(versionCode)||versionCode<1||versionCode>2100000000))throw Error("Invalid Android version code");
 const icon=`./assets/${target}-icon.png`;
 return {...config,icon,name:app.name+(review?" Review":""),slug:app.slug+(review?"-review":""),scheme,
 ios:{...config.ios,bundleIdentifier:app.identifier+suffix},
 android:{...config.android,icon,adaptiveIcon:{foregroundImage:`./assets/${target}-adaptive.png`,backgroundColor:target==="clinic"?"#0B3650":"#0B746D"},package:app.identifier+suffix,...(versionCode?{versionCode}:{})},
 extra:{...config.extra,mobileTarget:target,reviewOnly:review}};
}
module.exports={mobileTarget,variantConfig};
