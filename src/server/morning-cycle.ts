import {ensureCurrentOperatingDay} from "@/server/operating-day-store";
import {readOperatingMode} from "@/server/operating-mode";
import {publishDailyBrief,readPublishedDailyBrief} from "@/server/published-daily-house-brief";
import {captureOperationalReportingCheckpoint} from "@/server/operational-reporting-daily";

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

/**
 * Canonical morning sequence:
 * 07:00+ ensure the shared operating date is rolled over according to the
 * centrally persisted DEVELOPMENT / PILOT / LIVE operating mode.
 * 07:05+ publish only after the immutable Daily Brief readiness gate passes.
 * Repeated invocations are safe: rollover and publication are both idempotent.
 */
export async function runMorningCycle(input:MorningCycleInput){
 const {document:_document,operatingDate:targetDate,...result}=await ensureCurrentOperatingDay(input);
 const operatingMode=await readOperatingMode();
 const rollover={...result,mode:operatingMode.state.mode};
 const reportingCheckpoint=await captureOperationalReportingCheckpoint(targetDate,`${input.actor} · 07:00 operational reporting checkpoint`).catch(error=>({status:"UNAVAILABLE" as const,checkpoint:null,error:error instanceof Error?error.message:"Operational reporting checkpoint failed."}));
 const existing=await readPublishedDailyBrief(targetDate);
 if(existing)return{ok:true,operatingDate:targetDate,...rollover,reportingCheckpoint,briefPublished:true,publishedAt:existing.generatedAt,reason:"ALREADY_PUBLISHED" as const};
 if(!briefPublicationWindowOpen())return{ok:true,operatingDate:targetDate,...rollover,reportingCheckpoint,briefPublished:false,publishedAt:null,reason:"BRIEF_PUBLICATION_WINDOW_PENDING" as const};
 const brief=await publishDailyBrief(targetDate,`${input.actor} · 07:05+ readiness publisher`);
 if(!brief)return{ok:false,operatingDate:targetDate,...rollover,reportingCheckpoint,briefPublished:false,publishedAt:null,reason:"BRIEF_SOURCE_NOT_READY" as const};
 return{ok:true,operatingDate:targetDate,...rollover,reportingCheckpoint,briefPublished:true,publishedAt:brief.generatedAt,reason:"PUBLISHED" as const};
}
