import {cookies} from "next/headers";
import {hasPropertyAccess} from "@/config/access/permissions";
import type {RuntimeState} from "@/domain/types";
import {operatingDateFor,rolloverRuntimeState} from "@/domain/operating-day";
import {appendAuditLedger,changedTopLevelKeys} from "@/server/audit-ledger";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {publishDailyBrief} from "@/server/published-daily-house-brief";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const HOUSE_TIME_ZONE="America/Mexico_City";
const BRIEF_PUBLISH_HOUR=7;
const BRIEF_PUBLISH_MINUTE=5;

async function authorizedUser(){
  const store=await cookies();const user=await sessionUser(store.get("houseos_session")?.value);if(!user)return null;
  const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return null;
  return user;
}

function briefPublicationReady(at=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:HOUSE_TIME_ZONE,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(at).filter(part=>part.type!=="literal").map(part=>[part.type,part.value]));
  const hour=Number(parts.hour),minute=Number(parts.minute);
  return hour>BRIEF_PUBLISH_HOUR||(hour===BRIEF_PUBLISH_HOUR&&minute>=BRIEF_PUBLISH_MINUTE);
}

async function ensureMorningBrief(targetDate:string){
  if(!briefPublicationReady())return false;
  try{return Boolean(await publishDailyBrief(targetDate,"SYSTEM · Operating-day 07:05+ backup publisher"));}catch{return false;}
}

const pendingPublication=(targetDate:string,rolledOver:boolean,extra:Record<string,unknown>={})=>Response.json({ok:true,operatingDate:targetDate,rolledOver,briefPublished:false,reason:"BRIEF_PUBLICATION_WINDOW_PENDING",...extra},{headers:{"cache-control":"no-store"}});

export async function POST(){
  const user=await authorizedUser();if(!user)return Response.json({error:"Unauthorized"},{status:401});
  const targetDate=operatingDateFor();
  for(let attempt=0;attempt<2;attempt++){
    const current=await getSharedDocument("house");
    if(!current?.state){
      if(!briefPublicationReady())return pendingPublication(targetDate,false,{reason:"BRIEF_PUBLICATION_WINDOW_PENDING_AND_HOUSE_STATE_NOT_INITIALIZED"});
      const briefPublished=await ensureMorningBrief(targetDate);
      if(!briefPublished)return Response.json({ok:false,operatingDate:targetDate,rolledOver:false,reason:"HOUSE_STATE_NOT_INITIALIZED_OR_BRIEF_SOURCE_NOT_READY",briefPublished:false},{status:503,headers:{"cache-control":"no-store"}});
      return Response.json({ok:true,operatingDate:targetDate,rolledOver:false,reason:"HOUSE_STATE_NOT_INITIALIZED",briefPublished:true},{headers:{"cache-control":"no-store"}});
    }
    const state=current.state as RuntimeState;
    if(state.operatingDate===targetDate){
      if(!briefPublicationReady())return pendingPublication(targetDate,false);
      const briefPublished=await ensureMorningBrief(targetDate);
      if(!briefPublished)return Response.json({ok:false,operatingDate:targetDate,rolledOver:false,briefPublished:false,reason:"BRIEF_SOURCE_NOT_READY"},{status:503,headers:{"cache-control":"no-store"}});
      return Response.json({ok:true,operatingDate:targetDate,rolledOver:false,briefPublished:true},{headers:{"cache-control":"no-store"}});
    }
    const next=rolloverRuntimeState(state,targetDate);
    const result=await saveSharedDocument("house",next,current.revision,"House OS");
    if(!result.ok)continue;
    const changed=changedTopLevelKeys(state,next);
    try{await appendAuditLedger({actor:"House OS",action:"OPERATING_DAY_ROLLOVER",scope:"house",target:targetDate,changedKeys:changed,source:"HOUSE_OS",beforeRevision:current.revision,afterRevision:result.document.revision,note:`07:00 Mexico City operating-day boundary triggered while ${user.displayName} had House OS open.`});}catch{}
    if(!briefPublicationReady())return pendingPublication(targetDate,true,{previousOperatingDate:state.operatingDate,revision:result.document.revision});
    const briefPublished=await ensureMorningBrief(targetDate);
    if(!briefPublished)return Response.json({ok:false,operatingDate:targetDate,rolledOver:true,previousOperatingDate:state.operatingDate,revision:result.document.revision,briefPublished:false,reason:"BRIEF_SOURCE_NOT_READY"},{status:503,headers:{"cache-control":"no-store"}});
    return Response.json({ok:true,operatingDate:targetDate,rolledOver:true,previousOperatingDate:state.operatingDate,revision:result.document.revision,briefPublished:true},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({error:"House state changed during rollover. House OS will retry automatically."},{status:409,headers:{"cache-control":"no-store"}});
}
