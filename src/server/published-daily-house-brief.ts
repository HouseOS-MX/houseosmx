import {briefBirthdayData} from '@/domain/daily-brief-birthdays';
import {readCanonicalData} from './canonical-data';
import {humanAttributionOf,type HumanAttributed} from '@/domain/human-attribution';
import {scheduleTouchesDate} from "@/domain/schedule-roster";
import {getSharedDocument,saveSharedDocument,readSharedDocumentFields} from "@/server/house-store";
import {readDailyBriefSnapshot,refreshDailyBriefSnapshotFromFreshSources,type DailyBriefGuestData,type DailyBriefTurnover} from "@/server/daily-house-brief-snapshot";
import {getCloudbedsBirthdayHorizon} from "@/server/cloudbeds-birthday-horizon";
import {readPreviewBirthdayHorizon,readPreviewGuestConfig} from "@/server/preview-guest-fixtures";
import {getBirthdayPartyContexts,type BirthdayPartyContext} from "@/server/cloudbeds-travel-party";
import {readDailyBriefSources} from '@/server/daily-brief-source-read';
import {evaluateEventReadiness,eventStartAt} from '@/domain/event-readiness-three-s';
import {composeDailyBrief,currentBriefNoShows,briefHumanText,type BriefReadiness,type BriefOperationalSources,type DailyBriefOperationalView} from '@/domain/daily-brief-operational-view';
import {withReturningArrivalsBrief} from './returning-arrivals-brief';
import {scheduleIssues,validateScheduleWeek,weekStartForDate} from '@/domain/schedule-roster';
import type {GuestCase} from '@/domain/types';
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
 date?:string;
 title:string;
 start:string;
 location:string;
 owner:string;
 standardTitle:string|null;
 departmentWork:Array<{department:string;task:string}>;
 readiness?:BriefReadiness;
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

export type PublishedDailyHouseBrief=HumanAttributed&{
 calendarNotice?:string;
 version:1;
 date:string;
 briefTime:"07:00";
 generatedAt:string;
 sourceSnapshotGeneratedAt:string;
 operationalView?:DailyBriefOperationalView;
 publicationHistory?:Array<HumanAttributed&{revision:number;republishedAt:string;republishedBy:string;brief:Omit<PublishedDailyHouseBrief,'publicationHistory'>}>;
 data:{
  today:CloudbedsTodaySnapshot|null;
  turnover:DailyBriefTurnover|null;
  guests:PublishedGuestData|null;
  guestMoments:GuestMomentState;
  programming:PublishedProgrammingItem[];
  coverage:ScheduleAssignment[];
  exceptions:PublishedException[];
  operationalSources?:BriefOperationalSources;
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
  ...humanAttributionOf(row),
  version:1,
  date,
  briefTime:"07:00",
  generatedAt:row.generatedAt,
  sourceSnapshotGeneratedAt:row.sourceSnapshotGeneratedAt,
  operationalView:row.operationalView?.version===1?row.operationalView:undefined,
  publicationHistory:Array.isArray(row.publicationHistory)?row.publicationHistory:undefined,
  data:{
   today:data.today??null,
   turnover:data.turnover??null,
   guests:data.guests??null,
   guestMoments:normalizeGuestMomentState(data.guestMoments),
   programming:Array.isArray(data.programming)?data.programming:[],
   coverage:Array.isArray(data.coverage)?data.coverage:[],
   exceptions:selectDailyBriefExceptions(Array.isArray(data.exceptions)?data.exceptions:[]),
   operationalSources:data.operationalSources,
  },
 };
}

// Older editions kept only the start clock and the exact four-hour readiness deadline.
// Exclude a carryover only when both agree on yesterday's Mexico City start.
// An early morning event can itself have a deadline on the previous date.
function previousNight(item:PublishedProgrammingItem,date:string){
 if(item.date)return item.date!==date;
 const readyBy=item.readiness?.readyBy;
 if(!readyBy||!Number.isFinite(Date.parse(date)))return false;
 const yesterday=eventStartAt({date:addDays(date,-1),start:item.start});
 return !!yesterday&&Date.parse(readyBy)+4*3_600_000===yesterday.getTime();
}

export async function readPublishedDailyBrief(date:string){
 const document=await getSharedDocument(scopeFor(date));
 const brief=parsedPublished(document?.state,date);
 if(!brief)return null;
 const excluded=new Set(brief.data.programming.filter(item=>previousNight(item,date)));
 if(!excluded.size)return brief;
 const programming=brief.data.programming.filter(item=>!excluded.has(item));

 // Correct the active display from retained facts only. Never rewrite a publication or its history.
 const corrected={...brief,data:{...brief.data,programming}};
 const saved=brief.operationalView;
 if(saved){
  const view=composeDailyBrief(corrected);
  const section=view.sections.find(row=>row.title==='Programming today.');
  corrected.operationalView={...saved,
   sections:saved.sections.map(row=>section&&row.title===section.title?section:row),
   ...([...excluded].some(item=>item.readiness&&item.readiness.state!=='READY')
    ?{commitments:view.commitments,successConditions:view.successConditions}:{}),
  };
 }
 return corrected;
}

async function readPublishedAtScope(scope:string,date:string){
 const document=await getSharedDocument(scope);
 return parsedPublished(document?.state,date);
}

function toolsState(value:unknown):Partial<ToolsState>{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
}

function programmingFor(date:string,tools:Partial<ToolsState>):PublishedProgrammingItem[]{
 const events=(tools.calendarEvents??[]).filter((item:CalendarEvent)=>item.date===date&&scheduleTouchesDate(item,date)&&!item.briefArchive&&!item.recurrenceArchived&&item.status==="PUBLISHED"&&(item.type==="ACTIVITY"||item.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start));
 const standards=tools.standards??[];
 return events.map(event=>{
  const plan=(tools.eventPlans??[]).find(row=>row.eventId===event.id)??null;
  const e=evaluateEventReadiness({event,plan,standards});
  const standard=e.authorityType==='PINNED_ACTIVITY_STANDARD'?standards.find(row=>row.id===e.authorityId&&row.version===e.standardVersion):null;
  const incompleteOutcomes=e.incompleteReasons.filter(reason=>reason.includes('no required outcome')).length;
  return{
   id:event.id,
   date:event.date,
   title:event.title,
   start:event.start,
   location:event.location,
   owner:event.owner,
   standardTitle:standard?.title??null,
   departmentWork:[],
   readiness:{state:e.readiness,required:e.requiredActions,gaps:e.missingActionIds.length+e.unassignedActionIds.length+e.blockedActionIds.length+e.unresolvedBlockingDependencies.length+e.incompleteReasons.length,unassigned:e.unassignedActionIds.length,missing:e.missingActionIds.length,blocked:e.blockedActionIds.length,dependencies:e.unresolvedBlockingDependencies.length,incompleteOutcomes,otherIncomplete:e.incompleteReasons.length-incompleteOutcomes,readyBy:e.readyBy,standardVersion:e.standardVersion,authority:e.authorityType},
  };
 });
}

function coverageFor(date:string,tools:Partial<ToolsState>){
 return (tools.scheduleAssignments??[]).filter((item:ScheduleAssignment)=>scheduleTouchesDate(item,date)&&item.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start)||a.function.localeCompare(b.function));
}

async function exceptionsFor():Promise<PublishedException[]>{
 const {threeS,control,queue}=await readDailyBriefSources();
 return projectDailyBriefExceptions({signals:threeS.signals,controls:control.items,cloudbedsWork:[...queue.turnover,...queue.arrivalReadiness]});
}

export async function withCurrentDailyBriefExceptions(brief:PublishedDailyHouseBrief){
 if(brief.operationalView)return brief;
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
async function publishAtScope(date:string,actor:string,scope:string,republish?:{expectedGeneratedAt:string}){
 const startingDocument=await getSharedDocument(scope);
 const existing=parsedPublished(startingDocument?.state,date);
 if(existing&&!republish)return existing;
 if(republish&&(!existing||existing.generatedAt!==republish.expectedGeneratedAt))throw new Error('The published Brief changed. Refresh before republishing.');

 const core=await refreshDailyBriefSnapshotFromFreshSources(date,"SYSTEM · Daily House Brief post-07:00 source snapshot");
 if(!coreMorningPictureReady(date,core))return null;

 const priorPlanning=(core.data.guests as DailyBriefGuestData&{birthdayPlanning?:Record<string,BirthdayPartyContext>}).birthdayPlanning??{};
 let toolsDocument,guestMomentsDocument,houseDocument,sources:Awaited<ReturnType<typeof readDailyBriefSources>>,guests:PublishedGuestData|null;
 try{
  [toolsDocument,guestMomentsDocument,houseDocument,sources,guests]=await Promise.all([
   getSharedDocument("tools"),
   getSharedDocument("guest-moments"),
   getSharedDocument('house'),
   readDailyBriefSources(),
   guestsFor(date,core.data.guests),
  ]);
 }catch{
  return null;
 }
 if(!guests)return null;
 if(!toolsDocument||!houseDocument)return null;
 if(sources.queue.date!==date||sources.queue.asOf!==core.data.today.asOf)throw new Error('Current operational sources do not match the Brief date or source snapshot. No Brief was published.');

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
   exceptions:projectDailyBriefExceptions({signals:sources.threeS.signals,controls:sources.control.items,cloudbedsWork:[...sources.queue.turnover,...sources.queue.arrivalReadiness]}),
   operationalSources:{
    unresolvedOccupants:sources.queue.turnover.filter(row=>row.kind==='RECONCILE'&&row.readinessReason==='DEPARTURE'&&row.mappingConfidence!=='UNMAPPED').length,
    unmappedUnits:sources.queue.turnover.filter(row=>row.kind==='RECONCILE'&&row.mappingConfidence==='UNMAPPED').reduce((sum,row)=>sum+row.units,0),
    conflictingBeds:[...new Set(sources.queue.turnover.filter(row=>row.readinessReason==='OCCUPANCY_CONFLICT').map(row=>row.houseRoomNumber&&row.bedNumber?`${Number(row.houseRoomNumber)}-${row.bedNumber}`:briefHumanText(row.roomName)||'Location unavailable'))],
    currentNoShows:currentBriefNoShows((houseDocument?.state as {guestCases?:GuestCase[]}|null)?.guestCases??[],date,[...(core.data.today.arrivals??[]),...(core.data.today.departures??[]),...(core.data.today.inHouse??[])]),
    coverageIssues:coverageIssuesFor(date,tools),
   },
  },
 };
 published.operationalView=withReturningArrivalsBrief(composeDailyBrief(published),published.data.guests?.returningArrivalsBaseline);
 if(republish&&startingDocument&&existing){
  const {publicationHistory:history,...prior}=startingDocument.state as PublishedDailyHouseBrief;
  published.publicationHistory=[...(Array.isArray(history)?history:[]),{revision:startingDocument.revision,republishedAt:published.generatedAt,republishedBy:actor,brief:prior}];
 }

 for(let attempt=0;attempt<3;attempt++){
  const current=await getSharedDocument(scope);
  const prior=parsedPublished(current?.state,date);
  if(prior&&!republish)return prior;
  if(republish&&current?.revision!==startingDocument?.revision)throw new Error('The published Brief changed during regeneration. Refresh before republishing.');
  const saved=await saveSharedDocument(scope,published,current?.revision||0,actor);
  if(saved.ok){
   const retained=await readPublishedAtScope(scope,date);
   if(!retained||retained.generatedAt!==published.generatedAt)throw new Error('The new Brief could not be confirmed after publication. Refresh to check the retained result.');
   return retained;
  }
 }
 if(republish)throw new Error('The Brief was not republished because its retained revision changed. Refresh and try again.');
 return readPublishedAtScope(scope,date);
}

function coverageIssuesFor(date:string,tools:Partial<ToolsState>){
 const roster=coverageFor(date,tools);
 if(!roster.length)return[];
 const issues=[...scheduleIssues(roster,tools.people??[],weekStartForDate(date),roster),...validateScheduleWeek(roster,tools.people??[],weekStartForDate(date)).issues.filter(row=>row.kind==='COVERAGE'&&row.message.startsWith(date))];
 return[...new Set(issues.filter(row=>row.kind!=='POLICY').map(row=>briefHumanText(row.message)).filter((row):row is string=>Boolean(row)))].slice(0,3);
}

export async function publishDailyBrief(date:string,actor="SYSTEM · 07:05+ Daily House Brief"){
 return publishAtScope(date,actor,scopeFor(date));
}

/** Explicit authorized same-day edition; ordinary scheduled publication remains immutable. */
export async function republishDailyBrief(date:string,actor:string,expectedGeneratedAt:string){
 return publishAtScope(date,actor,scopeFor(date),{expectedGeneratedAt});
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

/** Keep the morning edition intact. Only suppress a birthday if we have positive
 * departure evidence for that reservation. This never calls Cloudbeds. */
export async function currentBriefBirthdays(brief:PublishedDailyHouseBrief){
 const {guests,guestMoments,today}=brief.data;
 const next=addDays(brief.date,1);
 if(!guests?.upcomingBirthdays?.some(g=>g.birthdayInDays===0||g.birthdayInDays===1)&&
    !Object.values(guestMoments??{}).some(g=>g.birthdayDate&&[brief.date,next].includes(g.birthdayDate.slice(0,10))))return brief;
 const property=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
 let latest:CloudbedsTodaySnapshot|undefined;
 if(today?.property?.id===property){
  const saved=await readCanonicalData<CloudbedsTodaySnapshot>('pms-today',property).catch(()=>null);
  const pms=saved?.data;
  if(pms?.ok&&pms.source==='cloudbeds'&&pms.date===brief.date&&pms.property?.id===property&&
    pms.asOf===saved?.sync.syncedAt&&Date.parse(pms.asOf)>Date.parse(brief.generatedAt)&&Date.parse(pms.asOf)<=Date.now()&&
    [pms.inHouse,pms.departures,pms.arrivals].every(list=>Array.isArray(list)&&list.every(row=>row&&typeof row.status==='string'&&(!row.checkOut||typeof row.checkOut==='string'))))latest=pms;
 }
 const data=briefBirthdayData(brief.data,brief.date,latest);
 if(data===brief.data)return brief;
 const projected={...brief,data};
 const stored=brief.operationalView;
 if(stored){
  const view=composeDailyBrief(projected),moments='Guest moments.';
  const sections=stored.sections.flatMap(s=>s.title===moments?view.sections.filter(v=>v.title===moments):[s]);
  projected.operationalView={...stored,sections,commitments:view.commitments,successConditions:view.successConditions};
 }
 return projected;
}

// A dated read overlay. Never republish, overwrite the morning record or
// refresh unrelated guest, financial or turnover sources during a calendar move.
export async function currentBriefProgramming(brief:PublishedDailyHouseBrief){
 brief=await currentBriefBirthdays(brief);
 try{
  const doc=await readSharedDocumentFields('tools',['calendarEvents','eventPlans','standards']);
  const tools=doc?.state as Partial<ToolsState>;
  if(!Array.isArray(tools?.calendarEvents)||!Array.isArray(tools.eventPlans))throw Error();
  const programming=programmingFor(brief.date,tools);
  const identity=(items:PublishedProgrammingItem[])=>JSON.stringify(items.map(i=>[i.id,i.start,i.title,i.owner,i.location]));
  if(identity(brief.data.programming)===identity(programming))return brief;
  const overlay={...brief,data:{...brief.data,programming},calendarNotice:'Schedule changed since publication. Today’s programming reflects House Calendar.'};
  const view=composeDailyBrief(overlay);
  if(brief.operationalView)overlay.operationalView={...brief.operationalView,sections:brief.operationalView.sections.map(s=>s.title==='Programming today.'?view.sections.find(v=>v.title===s.title)||s:s),commitments:view.commitments,successConditions:view.successConditions};
  return overlay;
 }catch{return {...brief,calendarNotice:'Live calendar unavailable. Showing the published schedule.'};}
}
