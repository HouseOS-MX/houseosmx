import type {OperatingMode} from "@/domain/operating-mode";
import type {RuntimeState} from "@/domain/types";
import {operatingDateFor,rolloverRuntimeState} from "@/domain/operating-day";
import {appendAuditLedger,changedTopLevelKeys} from "@/server/audit-ledger";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {carryHousekeepingCurrentWork} from "@/server/housekeeping-rollover";
import {readOperatingMode} from "@/server/operating-mode";
import {publishDailyBrief,readPublishedDailyBrief} from "@/server/published-daily-house-brief";

const HOUSE_TIME_ZONE="America/Mexico_City";
const BRIEF_EARLIEST_HOUR=7;
const BRIEF_EARLIEST_MINUTE=5;

type MorningCycleInput={actor:string;note:string;source?:"HOUSE_OS"|"SYSTEM"};

function mexicoClockParts(at=new Date()){
 return Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:HOUSE_TIME_ZONE,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(at).filter(part=>part.type!=="literal").map(part=>[part.type,part.value]));
}

export function briefPublicationWindowOpen(at=new Date()){
 const parts=mexicoClockParts(at),hour=Number(parts.hour),minute=Number(parts.minute);
 return hour>BRIEF_EARLIEST_HOUR||(hour===BRIEF_EARLIEST_HOUR&&minute>=BRIEF_EARLIEST_MINUTE);
}

async function ensureOperatingDay(targetDate:string,input:MorningCycleInput,mode:OperatingMode){
 for(let attempt=0;attempt<3;attempt++){
  const current=await getSharedDocument("house");
  if(!current?.state)return{rolledOver:false,stateInitialized:false,previousOperatingDate:null,revision:current?.revision||0,mode,housekeepingCarried:0};
  const state=current.state as RuntimeState;
  if(state.operatingDate===targetDate)return{rolledOver:false,stateInitialized:true,previousOperatingDate:state.operatingDate,revision:current.revision,mode,housekeepingCarried:0};
  const housekeepingCarried=await carryHousekeepingCurrentWork(state.operatingDate,targetDate,input.actor);
  const next=rolloverRuntimeState(state,targetDate,new Date(),mode);
  const saved=await saveSharedDocument("house",next,current.revision,input.actor);
  if(!saved.ok)continue;
  const changed=changedTopLevelKeys(state,next);
  try{
   await appendAuditLedger({
    actor:input.actor,
    action:"OPERATING_DAY_ROLLOVER",
    scope:"house",
    target:targetDate,
    changedKeys:changed,
    source:input.source??"SYSTEM",
    beforeRevision:current.revision,
    afterRevision:saved.document.revision,
    note:`${input.note} · mode ${mode}`,
   });
  }catch{}
  return{rolledOver:true,stateInitialized:true,previousOperatingDate:state.operatingDate,revision:saved.document.revision,mode,housekeepingCarried};
 }
 throw new Error("House state changed during operating-day rollover.");
}

/**
 * Canonical morning sequence:
 * 07:00+ ensure the shared operating date is rolled over according to the
 * centrally persisted DEVELOPMENT / PILOT / LIVE operating mode.
 * 07:05+ publish only after the immutable Daily Brief readiness gate passes.
 * Repeated invocations are safe: rollover and publication are both idempotent.
 */
export async function runMorningCycle(input:MorningCycleInput){
 const targetDate=operatingDateFor();
 const operatingMode=await readOperatingMode();
 const rollover=await ensureOperatingDay(targetDate,input,operatingMode.state.mode);
 const existing=await readPublishedDailyBrief(targetDate);
 if(existing)return{ok:true,operatingDate:targetDate,...rollover,briefPublished:true,publishedAt:existing.generatedAt,reason:"ALREADY_PUBLISHED" as const};
 if(!briefPublicationWindowOpen())return{ok:true,operatingDate:targetDate,...rollover,briefPublished:false,publishedAt:null,reason:"BRIEF_PUBLICATION_WINDOW_PENDING" as const};
 const brief=await publishDailyBrief(targetDate,`${input.actor} · 07:05+ readiness publisher`);
 if(!brief)return{ok:false,operatingDate:targetDate,...rollover,briefPublished:false,publishedAt:null,reason:"BRIEF_SOURCE_NOT_READY" as const};
 return{ok:true,operatingDate:targetDate,...rollover,briefPublished:true,publishedAt:brief.generatedAt,reason:"PUBLISHED" as const};
}
