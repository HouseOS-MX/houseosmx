export type GuestMomentFunction="Front Desk"|"Bar"|"Activities"|"Management";
export type GuestMomentActualContext="ALONE"|"WITH_GROUP"|"MEETING_PEOPLE"|"UNCLEAR";
export type GuestMomentSocialContext="PRIVATE"|"OPEN"|"SOCIAL"|"UNCLEAR";

export interface GuestMomentObservation{
 id:string;
 sourceFunction:GuestMomentFunction;
 actor:string;
 createdAt:string;
 actualContext:GuestMomentActualContext;
 socialContext:GuestMomentSocialContext;
 note:string;
}

export interface GuestMomentWork{
 function:GuestMomentFunction;
 owner:string;
 outcome:string;
}

export interface GuestMomentDecision{
 fact:string;
 recommendation:string;
 plan:string;
 owner:string;
 readyBy:string;
 decidedAt:string;
 decidedBy:string;
 work:GuestMomentWork[];
 generatedTaskIds:string[];
}

export interface GuestMomentRecord{
 key:string;
 kind:"BIRTHDAY";
 reservationID:string;
 guestID:string|null;
 guestName:string;
 birthdayDate:string|null;
 operatingDate:string;
 createdAt:string;
 observations:GuestMomentObservation[];
 decision?:GuestMomentDecision;
}

export type GuestMomentState=Record<string,GuestMomentRecord>;

const actualContexts=new Set<GuestMomentActualContext>(["ALONE","WITH_GROUP","MEETING_PEOPLE","UNCLEAR"]);
const socialContexts=new Set<GuestMomentSocialContext>(["PRIVATE","OPEN","SOCIAL","UNCLEAR"]);
const functions=new Set<GuestMomentFunction>(["Front Desk","Bar","Activities","Management"]);

export const guestMomentKey=(reservationID:string,guestID:string|null|undefined,guestName:string)=>`${reservationID}:${guestID||guestName}`;

function cleanWork(value:unknown):GuestMomentWork[]{
 if(!Array.isArray(value))return[];
 return value.flatMap(row=>{
  if(!row||typeof row!=="object")return[];
  const item=row as Partial<GuestMomentWork>;
  if(!item.function||!functions.has(item.function)||!String(item.outcome||"").trim())return[];
  return[{function:item.function,owner:String(item.owner||item.function).trim()||item.function,outcome:String(item.outcome).trim()}];
 });
}

function cleanDecision(value:unknown):GuestMomentDecision|undefined{
 if(!value||typeof value!=="object")return undefined;
 const row=value as Partial<GuestMomentDecision>;
 if(!String(row.fact||"").trim()&&!String(row.recommendation||"").trim()&&!String(row.plan||"").trim())return undefined;
 return{
  fact:String(row.fact||"").trim(),
  recommendation:String(row.recommendation||"").trim(),
  plan:String(row.plan||"").trim(),
  owner:String(row.owner||"").trim(),
  readyBy:String(row.readyBy||"").trim(),
  decidedAt:String(row.decidedAt||new Date(0).toISOString()),
  decidedBy:String(row.decidedBy||"House OS").trim(),
  work:cleanWork(row.work),
  generatedTaskIds:Array.isArray(row.generatedTaskIds)?row.generatedTaskIds.map(String).filter(Boolean):[],
 };
}

function cleanObservations(value:unknown):GuestMomentObservation[]{
 if(!Array.isArray(value))return[];
 return value.flatMap(row=>{
  if(!row||typeof row!=="object")return[];
  const item=row as Partial<GuestMomentObservation>;
  const actual=actualContexts.has(item.actualContext as GuestMomentActualContext)?item.actualContext as GuestMomentActualContext:"UNCLEAR";
  const social=socialContexts.has(item.socialContext as GuestMomentSocialContext)?item.socialContext as GuestMomentSocialContext:"UNCLEAR";
  const source=functions.has(item.sourceFunction as GuestMomentFunction)?item.sourceFunction as GuestMomentFunction:"Management";
  return[{id:String(item.id||`GMO-${Date.now()}-${Math.random().toString(36).slice(2,7)}`),sourceFunction:source,actor:String(item.actor||source),createdAt:String(item.createdAt||new Date().toISOString()),actualContext:actual,socialContext:social,note:String(item.note||"").trim()}];
 }).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
}

export function normalizeGuestMomentState(value:unknown):GuestMomentState{
 if(!value||typeof value!=="object"||Array.isArray(value))return{};
 const out:GuestMomentState={};
 for(const [key,raw] of Object.entries(value as Record<string,unknown>)){
  if(!raw||typeof raw!=="object")continue;
  const row=raw as Partial<GuestMomentRecord>;
  const reservationID=String(row.reservationID||key.split(":")[0]||"");
  const guestName=String(row.guestName||"Guest");
  if(!reservationID)continue;
  out[key]={
   key,
   kind:"BIRTHDAY",
   reservationID,
   guestID:row.guestID?String(row.guestID):null,
   guestName,
   birthdayDate:row.birthdayDate?String(row.birthdayDate):null,
   operatingDate:String(row.operatingDate||""),
   createdAt:String(row.createdAt||new Date(0).toISOString()),
   observations:cleanObservations(row.observations),
   decision:cleanDecision(row.decision),
  };
 }
 return out;
}

export function mergeGuestMomentState(remote:unknown,current:GuestMomentState):GuestMomentState{
 const base=normalizeGuestMomentState(remote);
 const merged:{[key:string]:GuestMomentRecord}={...base};
 for(const [key,local] of Object.entries(current)){
  const existing=base[key];
  if(!existing){merged[key]=local;continue;}
  const observations=[...existing.observations,...local.observations].filter((row,index,rows)=>rows.findIndex(candidate=>candidate.id===row.id)===index).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  const remoteDecision=existing.decision,localDecision=local.decision;
  let decision=remoteDecision;
  if(localDecision&&(!remoteDecision||localDecision.decidedAt>=remoteDecision.decidedAt))decision=localDecision;
  if(decision&&remoteDecision&&localDecision){decision={...decision,generatedTaskIds:[...new Set([...(remoteDecision.generatedTaskIds||[]),...(localDecision.generatedTaskIds||[])])]};}
  merged[key]={...existing,...local,observations,decision};
 }
 return merged;
}
