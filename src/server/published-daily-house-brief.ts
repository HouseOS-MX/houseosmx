import {scheduleTouchesDate} from "@/domain/schedule-roster";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {readDailyBriefSnapshot,refreshDailyBriefSnapshotFromFreshSources,type DailyBriefGuestData,type DailyBriefTurnover} from "@/server/daily-house-brief-snapshot";
import {getCloudbedsBirthdayHorizon} from "@/server/cloudbeds-birthday-horizon";
import {readPreviewBirthdayHorizon,readPreviewGuestConfig} from "@/server/preview-guest-fixtures";
import {getBirthdayPartyContexts,type BirthdayPartyContext} from "@/server/cloudbeds-travel-party";
import {getRetainedControlQueue} from "@/server/control-engine";
import {getThreeSOverview} from "@/server/three-s-read";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {projectDailyBriefExceptions,selectDailyBriefExceptions} from "@/domain/daily-brief-exceptions";
import {normalizeGuestMomentState,type GuestMomentState} from "@/domain/guest-moments";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {CalendarEvent,ScheduleAssignment,ToolsState} from "@/domain/tools";

const scopeFor=(date:string)=>`published-daily-house-brief:${date}`;
const dayMs=86_400_000;
const addDays=(date:string,days:number)=>new Date(new Date(`${date}T00:00:00Z`).getTime()+days*dayMs).toISOString().slice(0,10);
const birthdayKey=(guest:{reservationID:string;guestID:string|null;guestName:string})=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;

export type PublishedProgrammingItem={
 id:string;
 title:string;
 start:string;
 location:string;
 owner:string;
 standardTitle:string|null;
 departmentWork:Array<{department:string;task:string}>;
};

export type PublishedException={
 id:string;
 kind:"SIGNAL"|"CONTROL";
 title:string;
 summary:string|null;
 owner:string|null;
 deadline:string|null;
};

export type PublishedGuestData=DailyBriefGuestData&{
 birthdayPlanning:Record<string,BirthdayPartyContext>;
};

export type PublishedDailyHouseBrief={
 version:1;
 date:string;
 briefTime:"07:00";
 generatedAt:string;
 sourceSnapshotGeneratedAt:string;
 data:{
  today:CloudbedsTodaySnapshot|null;
  turnover:DailyBriefTurnover|null;
  guests:PublishedGuestData|null;
  guestMoments:GuestMomentState;
  programming:PublishedProgrammingItem[];
  coverage:ScheduleAssignment[];
  exceptions:PublishedException[];
 };
};

type ReadyDailyBriefSnapshot=NonNullable<Awaited<ReturnType<typeof readDailyBriefSnapshot>>>&{
 data:{today:CloudbedsTodaySnapshot;turnover:DailyBriefTurnover;guests:DailyBriefGuestData};
};

function parsedPublished(value:unknown,date:string):PublishedDailyHouseBrief|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<PublishedDailyHouseBrief>;
 if(row.version!==1||row.date!==date||row.briefTime!=="07:00"||typeof row.generatedAt!=="string"||typeof row.sourceSnapshotGeneratedAt!=="string")return null;
 if(!row.data||typeof row.data!=="object"||Array.isArray(row.data))return null;
 const data=row.data as PublishedDailyHouseBrief["data"];
 return{
  version:1,
  date,
  briefTime:"07:00",
  generatedAt:row.generatedAt,
  sourceSnapshotGeneratedAt:row.sourceSnapshotGeneratedAt,
  data:{
   today:data.today??null,
   turnover:data.turnover??null,
   guests:data.guests??null,
   guestMoments:normalizeGuestMomentState(data.guestMoments),
   programming:Array.isArray(data.programming)?data.programming:[],
   coverage:Array.isArray(data.coverage)?data.coverage:[],
   exceptions:selectDailyBriefExceptions(Array.isArray(data.exceptions)?data.exceptions:[]),
  },
 };
}

export async function readPublishedDailyBrief(date:string){
 const document=await getSharedDocument(scopeFor(date));
 return parsedPublished(document?.state,date);
}

async function readPublishedAtScope(scope:string,date:string){
 const document=await getSharedDocument(scope);
 return parsedPublished(document?.state,date);
}

function toolsState(value:unknown):Partial<ToolsState>{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
}

function programmingFor(date:string,tools:Partial<ToolsState>):PublishedProgrammingItem[]{
 const events=(tools.calendarEvents??[]).filter((item:CalendarEvent)=>scheduleTouchesDate(item,date)&&item.status==="PUBLISHED"&&(item.type==="ACTIVITY"||item.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start));
 const standards=tools.standards??[];
 return events.map(event=>{
  const standard=standards.find(row=>row.id===event.activityStandardId&&row.status==="PUBLISHED");
  return{
   id:event.id,
   title:event.title,
   start:event.start,
   location:event.location,
   owner:event.owner,
   standardTitle:standard?.title??null,
   departmentWork:(standard?.activityDefinition?.departmentWork??[]).filter(row=>["Activities","Bar","Front Desk","Marketing"].includes(row.department)).map(row=>({department:row.department,task:row.task})),
  };
 });
}

function coverageFor(date:string,tools:Partial<ToolsState>){
 return (tools.scheduleAssignments??[]).filter((item:ScheduleAssignment)=>scheduleTouchesDate(item,date)&&item.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start)||a.function.localeCompare(b.function));
}

async function exceptionsFor():Promise<PublishedException[]>{
 const [threeS,control,cloudbeds]=await Promise.all([getThreeSOverview(),getRetainedControlQueue(),getCloudbedsOperationsQueue()]);
 return projectDailyBriefExceptions({signals:threeS.signals,controls:control.items,cloudbedsWork:[...cloudbeds.turnover,...cloudbeds.arrivalReadiness]});
}

export async function withCurrentDailyBriefExceptions(brief:PublishedDailyHouseBrief){
 const exceptions=await exceptionsFor();
 return{...brief,data:{...brief.data,exceptions}};
}

async function guestsFor(date:string,base:DailyBriefGuestData|null):Promise<PublishedGuestData|null>{
 if(!base)return null;
 const priorPlanning=(base as DailyBriefGuestData&{birthdayPlanning?:Record<string,BirthdayPartyContext>}).birthdayPlanning??{};
 const horizonEnd=addDays(date,Math.max(0,(base.birthdayHorizonDays||7)-1));
 // Birthday truth is a publication prerequisite. If this second, DOB-enriched
 // horizon cannot be read, the caller must withhold the immutable brief instead
 // of freezing a morning record that may silently omit a birthday.
 const preview=await readPreviewBirthdayHorizon(date);
 const enriched=preview??await getCloudbedsBirthdayHorizon(date,horizonEnd);
 if(enriched.diagnostics.complete===false)throw new Error("Cloudbeds birthday horizon is incomplete; immutable brief publication withheld.");
 const birthdays=new Map<string,DailyBriefGuestData["upcomingBirthdays"][number]>();
 for(const guest of base.upcomingBirthdays??[])birthdays.set(birthdayKey(guest),guest);
 for(const guest of enriched.upcomingBirthdays)birthdays.set(birthdayKey(guest),guest);
 const upcomingBirthdays=[...birthdays.values()].sort((a,b)=>(a.birthdayDate||"").localeCompare(b.birthdayDate||"")||a.guestName.localeCompare(b.guestName));
 const livePlanning=await getBirthdayPartyContexts(upcomingBirthdays).catch(()=>({}));
 return{...base,upcomingBirthdays,birthdayPlanning:{...priorPlanning,...livePlanning}};
}

function coreMorningPictureReady(date:string,core:Awaited<ReturnType<typeof readDailyBriefSnapshot>>):core is ReadyDailyBriefSnapshot{
 if(!core||core.date!==date)return false;
 const {today,turnover,guests}=core.data;
 if(!today||!turnover||!guests)return false;
 if(today.date!==date||turnover.date!==date||guests.date!==date)return false;
 return true;
}

/**
 * Publishes one immutable morning brief for the 07:00 operating-day boundary.
 * 07:05 is only the earliest publication target, never a forced deadline.
 * Every publication attempt first force-refreshes the required Cloudbeds source
 * domains and rejects pre-07:00 or stale fallback data. Shared operational
 * sources must also be readable before the record is frozen.
 */
async function publishAtScope(date:string,actor:string,scope:string){
 const existing=await readPublishedAtScope(scope,date);
 if(existing)return existing;

 const core=await refreshDailyBriefSnapshotFromFreshSources(date,"SYSTEM · Daily House Brief post-07:00 source snapshot");
 if(!coreMorningPictureReady(date,core))return null;

 const priorPlanning=(core.data.guests as DailyBriefGuestData&{birthdayPlanning?:Record<string,BirthdayPartyContext>}).birthdayPlanning??{};
 let toolsDocument,guestMomentsDocument,exceptions:PublishedException[],guests:PublishedGuestData|null;
 try{
  [toolsDocument,guestMomentsDocument,exceptions,guests]=await Promise.all([
   getSharedDocument("tools"),
   getSharedDocument("guest-moments"),
   exceptionsFor(),
   guestsFor(date,core.data.guests),
  ]);
 }catch{
  return null;
 }
 if(!guests)return null;

 const tools=toolsState(toolsDocument?.state);
 const published:PublishedDailyHouseBrief={
  version:1,
  date,
  briefTime:"07:00",
  generatedAt:new Date().toISOString(),
  sourceSnapshotGeneratedAt:core.refreshedAt,
  data:{
   today:core.data.today,
   turnover:core.data.turnover,
   guests:{...guests,birthdayPlanning:{...priorPlanning,...guests.birthdayPlanning}},
   guestMoments:normalizeGuestMomentState(guestMomentsDocument?.state),
   programming:programmingFor(date,tools),
   coverage:coverageFor(date,tools),
   exceptions,
  },
 };

 for(let attempt=0;attempt<3;attempt++){
  const current=await getSharedDocument(scope);
  const prior=parsedPublished(current?.state,date);
  if(prior)return prior;
  const saved=await saveSharedDocument(scope,published,current?.revision||0,actor);
  if(saved.ok)return published;
 }
 return readPublishedAtScope(scope,date);
}

export async function publishDailyBrief(date:string,actor="SYSTEM · 07:05+ Daily House Brief"){
 return publishAtScope(date,actor,scopeFor(date));
}

const previewBriefScope=(runTag:string,date:string)=>`preview-rehearsal:daily-brief:${runTag}:${date}`;

export async function readPreviewPublishedDailyBrief(){
 const config=await readPreviewGuestConfig();
 return config?readPublishedAtScope(previewBriefScope(config.runTag,config.operatingDate),config.operatingDate):null;
}

export async function publishPreviewDailyBrief(actor:string){
 const config=await readPreviewGuestConfig();
 if(!config)throw new Error("An active isolated Preview guest rehearsal is required.");
 return publishAtScope(config.operatingDate,actor,previewBriefScope(config.runTag,config.operatingDate));
}
