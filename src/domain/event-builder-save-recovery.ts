import type {CalendarEvent,EventPlan,StandardTemplateDefinition,ToolsState} from './tools';
import {sameEventResults} from './event-results-draft';
import type {PreparedSharedWrite} from '@/lib/use-shared-state';

export type BuilderPendingSave={kind:'PLAN'|'STANDARD';record:EventPlan|StandardTemplateDefinition;event?:CalendarEvent;publish?:boolean;prepared?:boolean;command?:PreparedSharedWrite;confirmed?:EventPlan|StandardTemplateDefinition;formDraft?:EventPlan;formBasics?:BuilderBasics};
export type BuilderBasics={title:string;start:string;end:string;location:string;owner:string;expectedAttendance?:number;capacity?:number;ticketPrice?:number};
export type BuilderRecovery={version:1;identity:string;context:string;draft:EventPlan;basics:BuilderBasics;basePlan?:EventPlan;baseStandard?:StandardTemplateDefinition;sourceBaseline?:{event:CalendarEvent;plan:EventPlan};pending?:BuilderPendingSave};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const bare=(v:unknown):unknown=>Array.isArray(v)?v.map(bare):object(v)?Object.fromEntries(Object.entries(v).filter(([key])=>key!=='humanAttribution').map(([key,item])=>[key,bare(item)])):v;
export const sameBuilderRecord=(left:unknown,right:unknown)=>sameEventResults(bare(left),bare(right));
/** Only the exact named delta may be retained for an original explicit retry.
 * Full document initialization and unrelated collections are never replayed. */
export function builderOriginalCommand(value:PreparedSharedWrite,pending:BuilderPendingSave):PreparedSharedWrite|null{
 try{
  const body=JSON.parse(value.body);if(!Number.isSafeInteger(value.expectedRevision)||value.expectedRevision<1||body.expectedRevision!==value.expectedRevision||Object.keys(body).sort().join(',')!=='expectedRevision,toolsDelta')return null;
  const delta=body.toolsDelta;if(!object(delta)||Object.keys(delta).sort().join(',')!=='collections,fields'||!object(delta.fields)||Object.keys(delta.fields).length||!object(delta.collections))return null;
  const collection=pending.kind==='PLAN'?'eventPlans':'standards',allowed=pending.kind==='PLAN'&&pending.publish?[collection,'calendarEvents']:[collection];
  if(!Object.keys(delta.collections).length||Object.keys(delta.collections).some(key=>!allowed.includes(key)))return null;
  for(const [key,change] of Object.entries(delta.collections)){
   if(!object(change)||Object.keys(change).some(key=>!['upsert','removeIds','order'].includes(key))||!Array.isArray(change.removeIds)||change.removeIds.length||!Array.isArray(change.upsert)||change.upsert.length!==1)return null;
   const expected=key==='calendarEvents'?pending.event&&{...pending.event,status:'PUBLISHED'}:pending.record;
   if(!expected||!sameBuilderRecord(change.upsert[0],expected)||change.order!==undefined&&(!Array.isArray(change.order)||!change.order.every(item=>typeof item==='string')||new Set(change.order).size!==change.order.length))return null;
  }
  if(!delta.collections[collection])return null;
  return{body:value.body,expectedRevision:value.expectedRevision};
 }catch{return null;}
}
export function builderSavedRecord(pending:BuilderPendingSave,state:ToolsState){
 const rows=(pending.kind==='PLAN'?state.eventPlans:state.standards).filter(row=>row.id===pending.record.id);
 if(rows.length!==1)return null;
 if(pending.kind==='PLAN'){
  const desired=pending.record as EventPlan,events=state.calendarEvents.filter(event=>event.id===desired.eventId);
  if((rows[0] as EventPlan).eventId!==desired.eventId||events.length!==1||events[0].date!==pending.event?.date||pending.publish&&events[0].status!=='PUBLISHED')return null;
 }
 return sameBuilderRecord(rows[0],pending.confirmed??pending.record)?rows[0]:null;
}
const planShape=(v:unknown):v is EventPlan=>object(v)&&['id','eventId','status','intention','guestPromise','notes'].every(key=>typeof v[key]==='string')&&['dependencies','contingencies','contentCapture','closeConditions'].every(key=>Array.isArray(v[key])&&(v[key] as unknown[]).every(item=>typeof item==='string'))&&['experienceStandards','antiStandards','decisionRules','departmentWork','successMeasures'].every(key=>v[key]===undefined||Array.isArray(v[key]));
export function builderRecovery(value:unknown,identity:string,context:string):BuilderRecovery|null{
 if(!object(value)||value.version!==1||value.identity!==identity||value.context!==context||!planShape(value.draft)||!object(value.basics))return null;
 const basics=value.basics;
 if(!['title','start','end','location','owner'].every(key=>typeof basics[key]==='string')||['expectedAttendance','capacity','ticketPrice'].some(key=>basics[key]!==undefined&&!Number.isFinite(basics[key])))return null;
 if(value.basePlan!==undefined&&!planShape(value.basePlan))return null;
 if(value.baseStandard!==undefined&&(!object(value.baseStandard)||typeof value.baseStandard.id!=='string'||!object(value.baseStandard.activityDefinition)))return null;
 if(value.sourceBaseline!==undefined&&(!object(value.sourceBaseline)||!object(value.sourceBaseline.event)||typeof value.sourceBaseline.event.id!=='string'||!planShape(value.sourceBaseline.plan)))return null;
 if(value.pending!==undefined){const pending=value.pending;if(!object(pending)||!['PLAN','STANDARD'].includes(String(pending.kind))||!object(pending.record)||typeof pending.record.id!=='string'||pending.kind==='PLAN'&&(!planShape(pending.record)||!object(pending.event)||pending.event.id!==pending.record.eventId||typeof pending.event.date!=='string'))return null;
  if(pending.command!==undefined&&(!object(pending.command)||!builderOriginalCommand(pending.command as PreparedSharedWrite,pending as BuilderPendingSave)))return null;
 }
 return value as BuilderRecovery;
}
