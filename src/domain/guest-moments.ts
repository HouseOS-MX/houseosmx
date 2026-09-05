export type GuestMomentFunction="Front Desk"|"Bar"|"Activities"|"Management";
export type GuestMomentActualContext="ALONE"|"WITH_GROUP"|"MEETING_PEOPLE"|"UNCLEAR";
export type GuestMomentSocialContext="PRIVATE"|"OPEN"|"SOCIAL"|"UNCLEAR";
export type GuestMomentStatus="OBSERVING"|"PLAN_READY"|"AWAITING_APPROVAL"|"AUTHORIZED"|"COMPLETED"|"PREFERS_NO_ATTENTION"|"MISSED";
export type GuestMomentCompletionDisposition="COMPLETED"|"PREFERS_NO_ATTENTION"|"MISSED";
export type GuestMomentRetention="ALLOWED"|"DO_NOT_RETAIN";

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
 estimatedSpendMxn:number;
 decidedAt:string;
 decidedBy:string;
 work:GuestMomentWork[];
 generatedTaskIds:string[];
 approvalId?:string;
 approvalPolicyKey?:"GUEST_MOMENT_SPEND_GM"|"GUEST_MOMENT_SPEND_OWNER";
}

export interface GuestMomentSourceFacts{
 source:"CLOUDBEDS";
 reservationID:string;
 guestID:string|null;
 guestName:string;
 birthdayDate:string|null;
 checkIn:string|null;
 checkOut:string|null;
 capturedAt:string;
}

export interface GuestMomentCompletion{
 disposition:GuestMomentCompletionDisposition;
 completedAt:string;
 completedBy:string;
 actualSpendMxn?:number;
 guestResponse?:string;
 reason?:string;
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
 status:GuestMomentStatus;
 sourceFacts?:GuestMomentSourceFacts;
 contextDueAt?:string|null;
 requirementId?:string;
 observations:GuestMomentObservation[];
 decision?:GuestMomentDecision;
 completion?:GuestMomentCompletion;
 personalizationRetention:GuestMomentRetention;
 retentionOptOutAt?:string;
 retentionOptOutBy?:string;
}

export type GuestMomentState=Record<string,GuestMomentRecord>;

const actualContexts=new Set<GuestMomentActualContext>(["ALONE","WITH_GROUP","MEETING_PEOPLE","UNCLEAR"]);
const socialContexts=new Set<GuestMomentSocialContext>(["PRIVATE","OPEN","SOCIAL","UNCLEAR"]);
const functions=new Set<GuestMomentFunction>(["Front Desk","Bar","Activities","Management"]);
const statuses=new Set<GuestMomentStatus>(["OBSERVING","PLAN_READY","AWAITING_APPROVAL","AUTHORIZED","COMPLETED","PREFERS_NO_ATTENTION","MISSED"]);
const terminalStatuses=new Set<GuestMomentStatus>(["COMPLETED","PREFERS_NO_ATTENTION","MISSED"]);

export const guestMomentKey=(reservationID:string,guestID:string|null|undefined,guestName:string)=>`${reservationID}:${guestID||guestName}`;
export const guestMomentIsTerminal=(record:GuestMomentRecord)=>terminalStatuses.has(record.status);

export function guestMomentSpendPolicy(amount:number){
 const value=Number.isFinite(amount)?Math.max(0,amount):0;
 if(value<=300)return{authority:"STAFF" as const,approvalPolicyKey:null};
 if(value<=1000)return{authority:"GM" as const,approvalPolicyKey:"GUEST_MOMENT_SPEND_GM" as const};
 return{authority:"OWNER" as const,approvalPolicyKey:"GUEST_MOMENT_SPEND_OWNER" as const};
}

const prohibitedHospitalityPatterns=[
 /\bpassport\b/i,/\bpassport\s*(?:no|number|#)\b/i,/\bcvv\b/i,/\bcredit\s*card\s*(?:no|number|#)\b/i,/\bbank\s*account\b/i,/\bmedical\s+(?:diagnosis|history|record)\b/i,
];
export function validateGuestMomentHospitalityText(value:string){
 const clean=value.trim();
 if(prohibitedHospitalityPatterns.some(pattern=>pattern.test(clean)))throw new Error("Guest Moment notes may contain hospitality context only. Passport, payment and medical-dossier information must remain in its authoritative system.");
 return clean;
}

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
 const estimated=typeof row.estimatedSpendMxn==="number"&&Number.isFinite(row.estimatedSpendMxn)?Math.max(0,row.estimatedSpendMxn):0;
 const policy=row.approvalPolicyKey==="GUEST_MOMENT_SPEND_GM"||row.approvalPolicyKey==="GUEST_MOMENT_SPEND_OWNER"?row.approvalPolicyKey:undefined;
 return{
  fact:String(row.fact||"").trim(),recommendation:String(row.recommendation||"").trim(),plan:String(row.plan||"").trim(),owner:String(row.owner||"").trim(),readyBy:String(row.readyBy||"").trim(),estimatedSpendMxn:estimated,
  decidedAt:String(row.decidedAt||new Date(0).toISOString()),decidedBy:String(row.decidedBy||"House OS").trim(),work:cleanWork(row.work),generatedTaskIds:Array.isArray(row.generatedTaskIds)?row.generatedTaskIds.map(String).filter(Boolean):[],
  approvalId:row.approvalId?String(row.approvalId):undefined,approvalPolicyKey:policy,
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

function cleanSourceFacts(value:unknown):GuestMomentSourceFacts|undefined{if(!value||typeof value!=="object"||Array.isArray(value))return undefined;const row=value as Partial<GuestMomentSourceFacts>;if(!row.reservationID)return undefined;return{source:"CLOUDBEDS",reservationID:String(row.reservationID),guestID:row.guestID?String(row.guestID):null,guestName:String(row.guestName||"Guest"),birthdayDate:row.birthdayDate?String(row.birthdayDate):null,checkIn:row.checkIn?String(row.checkIn):null,checkOut:row.checkOut?String(row.checkOut):null,capturedAt:String(row.capturedAt||new Date(0).toISOString())};}
function cleanCompletion(value:unknown):GuestMomentCompletion|undefined{if(!value||typeof value!=="object"||Array.isArray(value))return undefined;const row=value as Partial<GuestMomentCompletion>;if(row.disposition!=="COMPLETED"&&row.disposition!=="PREFERS_NO_ATTENTION"&&row.disposition!=="MISSED")return undefined;return{disposition:row.disposition,completedAt:String(row.completedAt||new Date(0).toISOString()),completedBy:String(row.completedBy||"House OS"),actualSpendMxn:typeof row.actualSpendMxn==="number"&&Number.isFinite(row.actualSpendMxn)?Math.max(0,row.actualSpendMxn):undefined,guestResponse:row.guestResponse?String(row.guestResponse).trim():undefined,reason:row.reason?String(row.reason).trim():undefined};}

export function normalizeGuestMomentState(value:unknown):GuestMomentState{
 if(!value||typeof value!=="object"||Array.isArray(value))return{};
 const out:GuestMomentState={};
 for(const [key,raw] of Object.entries(value as Record<string,unknown>)){
  if(!raw||typeof raw!=="object")continue;
  const row=raw as Partial<GuestMomentRecord>;
  const reservationID=String(row.reservationID||key.split(":")[0]||"");const guestName=String(row.guestName||"Guest");if(!reservationID)continue;
  const decision=cleanDecision(row.decision),completion=cleanCompletion(row.completion);let status=statuses.has(row.status as GuestMomentStatus)?row.status as GuestMomentStatus:decision?guestMomentSpendPolicy(decision.estimatedSpendMxn).approvalPolicyKey?"AWAITING_APPROVAL":"AUTHORIZED":"OBSERVING";if(completion)status=completion.disposition;
  out[key]={key,kind:"BIRTHDAY",reservationID,guestID:row.guestID?String(row.guestID):null,guestName,birthdayDate:row.birthdayDate?String(row.birthdayDate):null,operatingDate:String(row.operatingDate||""),createdAt:String(row.createdAt||new Date(0).toISOString()),status,sourceFacts:cleanSourceFacts(row.sourceFacts),contextDueAt:row.contextDueAt===null?null:row.contextDueAt?String(row.contextDueAt):undefined,requirementId:row.requirementId?String(row.requirementId):undefined,observations:cleanObservations(row.observations),decision,completion,personalizationRetention:row.personalizationRetention==="DO_NOT_RETAIN"?"DO_NOT_RETAIN":"ALLOWED",retentionOptOutAt:row.retentionOptOutAt?String(row.retentionOptOutAt):undefined,retentionOptOutBy:row.retentionOptOutBy?String(row.retentionOptOutBy):undefined};
 }
 return out;
}

export function mergeGuestMomentState(remote:unknown,current:GuestMomentState):GuestMomentState{
 const base=normalizeGuestMomentState(remote),merged:{[key:string]:GuestMomentRecord}={...base};
 for(const [key,local] of Object.entries(current)){
  const existing=base[key];if(!existing){merged[key]=local;continue;}
  const observations=[...existing.observations,...local.observations].filter((row,index,rows)=>rows.findIndex(candidate=>candidate.id===row.id)===index).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  const remoteDecision=existing.decision,localDecision=local.decision;let decision=remoteDecision;if(localDecision&&(!remoteDecision||localDecision.decidedAt>=remoteDecision.decidedAt))decision=localDecision;if(decision&&remoteDecision&&localDecision)decision={...decision,generatedTaskIds:[...new Set([...(remoteDecision.generatedTaskIds||[]),...(localDecision.generatedTaskIds||[])])]};
  const completion=local.completion&&(!existing.completion||local.completion.completedAt>=existing.completion.completedAt)?local.completion:existing.completion;
  merged[key]={...existing,...local,sourceFacts:existing.sourceFacts||local.sourceFacts,observations,decision,completion,status:completion?.disposition||local.status,personalizationRetention:existing.personalizationRetention==="DO_NOT_RETAIN"||local.personalizationRetention==="DO_NOT_RETAIN"?"DO_NOT_RETAIN":"ALLOWED"};
 }
 return merged;
}

export function applyGuestMomentObservation(record:GuestMomentRecord,observation:GuestMomentObservation){if(guestMomentIsTerminal(record))throw new Error("This Guest Moment already has a final disposition.");if(record.personalizationRetention==="DO_NOT_RETAIN")throw new Error("This guest asked House OS not to retain personalization context.");return{...record,status:record.status==="OBSERVING"?"OBSERVING":record.status,observations:[...record.observations,{...observation,note:validateGuestMomentHospitalityText(observation.note)}]};}
export function applyGuestMomentDecision(record:GuestMomentRecord,decision:GuestMomentDecision){if(guestMomentIsTerminal(record))throw new Error("This Guest Moment already has a final disposition.");if(record.personalizationRetention==="DO_NOT_RETAIN")throw new Error("This guest asked House OS not to retain personalization context.");const clean={...decision,fact:validateGuestMomentHospitalityText(decision.fact),recommendation:validateGuestMomentHospitalityText(decision.recommendation),plan:validateGuestMomentHospitalityText(decision.plan),estimatedSpendMxn:Math.max(0,decision.estimatedSpendMxn)};const spend=guestMomentSpendPolicy(clean.estimatedSpendMxn);return{...record,status:spend.approvalPolicyKey?"AWAITING_APPROVAL":"AUTHORIZED" as GuestMomentStatus,decision:{...clean,approvalPolicyKey:spend.approvalPolicyKey||undefined}};}
export function applyGuestMomentCompletion(record:GuestMomentRecord,completion:GuestMomentCompletion,approvalStatus?:string|null){if(guestMomentIsTerminal(record))throw new Error("This Guest Moment already has a final disposition.");if(completion.disposition==="COMPLETED"){if(!record.decision)throw new Error("A Guest Moment cannot be completed without a recorded plan.");const spend=guestMomentSpendPolicy(record.decision.estimatedSpendMxn);if(spend.approvalPolicyKey&&approvalStatus!=="APPROVED")throw new Error("This Guest Moment cannot execute until the required spend approval is APPROVED.");}if(completion.disposition==="MISSED"&&!completion.reason?.trim())throw new Error("MISSED requires a reason so the failure remains explainable.");return{...record,status:completion.disposition,completion:{...completion,guestResponse:completion.guestResponse?validateGuestMomentHospitalityText(completion.guestResponse):undefined,reason:completion.reason?validateGuestMomentHospitalityText(completion.reason):undefined}};}
export function applyGuestMomentRetentionOptOut(record:GuestMomentRecord,actor:string,at=new Date().toISOString()):GuestMomentRecord{return{...record,personalizationRetention:"DO_NOT_RETAIN",retentionOptOutAt:at,retentionOptOutBy:actor,observations:[],decision:undefined,status:record.status==="COMPLETED"||record.status==="MISSED"?record.status:"PREFERS_NO_ATTENTION",completion:record.completion||{disposition:"PREFERS_NO_ATTENTION",completedAt:at,completedBy:actor,reason:"Guest personalization retention opt-out"}};}
