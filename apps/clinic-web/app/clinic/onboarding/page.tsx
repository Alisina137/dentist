import {Phase02Portal} from "@dandanlink/ui/phase02";
import {OwnerApplicationPortal} from "@dandanlink/ui/owner-application";
export default async function Page({searchParams}:{searchParams:Promise<{clinic?:string}>}){const params=await searchParams;return typeof params.clinic==="string"&&/^[a-f0-9-]{36}$/i.test(params.clinic)?<Phase02Portal audience="clinic" view="onboarding"/>:<OwnerApplicationPortal audience="clinic"/>;}
