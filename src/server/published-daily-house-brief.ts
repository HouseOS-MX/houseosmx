import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {readDailyBriefSnapshot,refreshDailyBriefSnapshotFromFreshSources,type DailyBriefGuestData,type DailyBriefTurnover} from "@/server/daily-house-brief-snapshot";
import {getCloudbedsBirthdayHorizon} from "@/server/cloudbeds-birthday-horizon";
import {getBirthdayPartyContexts,type BirthdayPartyContext} from "@/server/cloudbeds-travel-party";
import {getRetainedControlQueue} from "@/server/control-engine";
import {getThreeSOverview} from "@/server/three-s-read";
import {normalizeGuestMomentState,type GuestMomentState} from "@/domain/guest-moments";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {CalendarEvent,ScheduleAssignment,ToolsState} from "@/domain/tools";
import {readHotelDayConfig} from "@/server/preview-hotel-day";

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
 planPublished?:boolean;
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
   exceptions:Array.isArray(data.exceptions)?data.exceptions:[],
  },
 };
}

export async function readPublishedDailyBrief(date:string){
 const document=await getSharedDocument(scopeFor(date));
 return parsedPublished(document?.state,date);
}

function toolsState(value:unknown):Partial<ToolsState>{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
}

export function programmingFor(date:string,tools:Partial<ToolsState>):PublishedProgrammingItem[]{
 const events=(tools.calendarEvents??[]).filter((item:CalendarEvent)=>item.date===date&&item.status==="PUBLISHED"&&(item.type==="ACTIVITY"||item.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start));
 const standards=tools.standards??[];
 return events.map(event=>{
  const standard=standards.find(row=>row.id===event.activityStandardId&&row.status==="PUBLISHED");
  const plan=tools.eventPlans?.find(row=>row.eventId===event.id&&row.status==="PUBLISHED");
  const work=[...(plan?.departmentWork??[]),...(standard?.activityDefinition?.departmentWork??[])];
  const seen=new Set<string>();
  return{
   id:event.id,
   title:event.title,
   start:event.start,
   location:event.location,
   owner:event.owner,
   standardTitle:standard?.title??null,
   planPublished:Boolean(plan),
   departmentWork:work.filter(row=>{const key=row.department+":"+row.task.trim();if(seen.has(key))return false;seen.add(key);return true;}).map(row=>({department:row.department,task:row.task})),
  };
 });
}

function coverageFor(date:string,tools:Partial<ToolsState>){
 return (tools.scheduleAssignments??[]).filter((item:ScheduleAssignment)=>item.date===date&&item.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start)||a.function.localeCompare(b.function));
}

async function exceptionsFor():Promise<PublishedException[]>{
 const [threeS,control]=await Promise.all([getThreeSOverview(),getRetainedControlQueue()]);
 const out:PublishedException[]=[];
 for(const signal of threeS.signals){
  if(signal.severity!=="ATTENTION"&&signal.severity!=="CRITICAL"&&signal.polarity!=="STRENGTH")continue;
  out.push({id:signal.id,kind:"SIGNAL",title:signal.title,summary:signal.summary,owner:null,deadline:null});
 }
 for(const item of control.items){
  if(item.priority!=="CRITICAL"&&item.priority!=="HIGH"&&item.escalation.level==="NONE")continue;
  out.push({id:item.id,kind:"CONTROL",title:item.observation,summary:item.requiredOutcome||null,owner:item.owner||null,deadline:item.deadline||null});
 }
 return out.slice(0,8);
}

async function guestsFor(date:string,base:DailyBriefGuestData|null):Promise<PublishedGuestData|null>{
 if(!base)return null;
 const priorPlanning=(base as DailyBriefGuestData&{birthdayPlanning?:Record<string,BirthdayPartyContext>}).birthdayPlanning??{};
 const horizonEnd=addDays(date,Math.max(0,(base.birthdayHorizonDays||7)-1));
 const enriched=await getCloudbedsBirthdayHorizon(date,horizonEnd).catch(()=>null);
 const birthdays=new Map<string,DailyBriefGuestData["upcomingBirthdays"][number]>();
 for(const guest of base.upcomingBirthdays??[])birthdays.set(birthdayKey(guest),guest);
 for(const guest of enriched?.upcomingBirthdays??[])birthdays.set(birthdayKey(guest),guest);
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
export async function publishDailyBrief(date:string,actor="SYSTEM · 07:05+ Daily House Brief"){
 return publishAtScope(date,actor,scopeFor(date));
}

export async function readRehearsalBrief(date:string){
 const config=await readHotelDayConfig();
 if(!config)return null;
 return parsedPublished((await getSharedDocument(`preview-rehearsal:brief:${config.runTag}:${date}`))?.state,date);
}

/** Each isolated run exercises the same publisher without replacing today's
 * already-published morning record or changing the operating date. */
export async function publishRehearsalBrief(date:string,actor:string){
 const config=await readHotelDayConfig();
 if(!config)throw new Error("An active isolated DEVELOPMENT rehearsal is required.");
 return publishAtScope(date,actor,`preview-rehearsal:brief:${config.runTag}:${date}`,config.runTag);
}

async function publishAtScope(date:string,actor:string,scope:string,runTag?:string){
 const existing=parsedPublished((await getSharedDocument(scope))?.state,date);
 if(existing)return existing;

 const core=await refreshDailyBriefSnapshotFromFreshSources(date,"SYSTEM · Daily House Brief post-07:00 source snapshot");
 if(!coreMorningPictureReady(date,core))return null;
 if(runTag&&(core.data.today.source!=="SYNTHETIC_PREVIEW"||core.data.today.rehearsal?.runTag!==runTag))return null;

 const priorPlanning=(core.data.guests as DailyBriefGuestData&{birthdayPlanning?:Record<string,BirthdayPartyContext>}).birthdayPlanning??{};
 let toolsDocument,guestMomentsDocument,exceptions:PublishedException[],guests:PublishedGuestData|null;
 try{
  [toolsDocument,guestMomentsDocument,exceptions,guests]=await Promise.all([
   getSharedDocument("tools"),
   getSharedDocument("guest-moments"),
   exceptionsFor(),
   core.data.today.source==="SYNTHETIC_PREVIEW"?Promise.resolve({...core.data.guests,birthdayPlanning:{}}):guestsFor(date,core.data.guests),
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
  if(runTag&&(await readHotelDayConfig())?.runTag!==runTag)return null;
  const current=await getSharedDocument(scope);
  const prior=parsedPublished(current?.state,date);
  if(prior)return prior;
  const saved=await saveSharedDocument(scope,published,current?.revision||0,actor);
  if(saved.ok)return published;
 }
 return parsedPublished((await getSharedDocument(scope))?.state,date);
}
