import {cookies} from "next/headers";
import {hasPropertyAccess} from "@/config/access/permissions";
import type {RuntimeState} from "@/domain/types";
import {operatingDateFor,rolloverRuntimeState} from "@/domain/operating-day";
import {appendAuditLedger,changedTopLevelKeys} from "@/server/audit-ledger";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

async function authorizedUser(){
  const store=await cookies();const user=await sessionUser(store.get("houseos_session")?.value);if(!user)return null;
  const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return null;
  return user;
}

export async function POST(){
  const user=await authorizedUser();if(!user)return Response.json({error:"Unauthorized"},{status:401});
  const targetDate=operatingDateFor();
  for(let attempt=0;attempt<2;attempt++){
    const current=await getSharedDocument("house");
    if(!current?.state)return Response.json({ok:true,operatingDate:targetDate,rolledOver:false,reason:"HOUSE_STATE_NOT_INITIALIZED"},{headers:{"cache-control":"no-store"}});
    const state=current.state as RuntimeState;
    if(state.operatingDate===targetDate)return Response.json({ok:true,operatingDate:targetDate,rolledOver:false},{headers:{"cache-control":"no-store"}});
    const next=rolloverRuntimeState(state,targetDate);
    const result=await saveSharedDocument("house",next,current.revision,"House OS");
    if(!result.ok)continue;
    const changed=changedTopLevelKeys(state,next);
    try{await appendAuditLedger({actor:"House OS",action:"OPERATING_DAY_ROLLOVER",scope:"house",target:targetDate,changedKeys:changed,source:"HOUSE_OS",beforeRevision:current.revision,afterRevision:result.document.revision,note:`07:00 Mexico City operating-day boundary triggered while ${user.displayName} had House OS open.`});}catch{}
    return Response.json({ok:true,operatingDate:targetDate,rolledOver:true,previousOperatingDate:state.operatingDate,revision:result.document.revision},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({error:"House state changed during rollover. House OS will retry automatically."},{status:409,headers:{"cache-control":"no-store"}});
}
