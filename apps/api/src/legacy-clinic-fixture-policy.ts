/** Legacy integration fixtures only. Never enable direct clinic creation in a deployed app. */
export function permitsLegacyClinicFixtures(env:NodeJS.ProcessEnv=process.env){
 if(env.NODE_ENV!=="test"||env.DANDANLINK_LEGACY_FIXTURE_MODE!=="true")return false;
 try{const u=new URL(env.DATABASE_URL||"");return ["localhost","127.0.0.1","::1"].includes(u.hostname)&&u.pathname==="/dandan_test"}catch{return false}
}
