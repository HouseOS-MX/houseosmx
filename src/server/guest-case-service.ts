import {randomUUID} from "node:crypto";
import {guestContainmentRoomUpdate} from "@/domain/guest-containment";
import {applyGuestRecoveryAction,type GuestRecoveryAction} from "@/domain/guest-recovery";
import {operatingDateFor} from "@/domain/operating-day";
import type {GuestCase,RuntimeState} from "@/domain/types";
import type {CommitEvent} from "@/server/shared-commit";
import {getSharedDocument,saveSharedDocuments,type StoredUser} from "@/server/house-store";
import {getRequirementQueue} from "@/server/requirement-engine";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const text=(value:string|undefined)=>value?.trim()||"";
const stateFrom=(value:unknown)=>{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const parsed=value as Partial<RuntimeState>;
 return{
  ...parsed,
  operatingDate:parsed.operatingDate||operatingDateFor(),
  publishedRoster:parsed.publishedRoster??null,
  rooms:parsed.rooms??{},
  roomControls:parsed.roomControls??{},
  exceptions:parsed.exceptions??[],
  tasks:parsed.tasks??[],
  eventItems:parsed.eventItems??[],
  eventPreflight:parsed.eventPreflight??{},
  cashRequests:parsed.cashRequests??[],
  cashSources:parsed.cashSources??{RECEPTION_DRAWER:null,BAR_DRAWER:null,PETTY_CASH:null},
  payments:parsed.payments??[],
  guestCases:parsed.guestCases??[],
  auditTrail:parsed.auditTrail??[],
  handovers:parsed.handovers??[],
  standardAudits:parsed.standardAudits??[],
 } as RuntimeState;
};

export interface CreateGuestCaseInput{
 guest:string;
 reservationID:string;
 category:string;
 severity:GuestCase["severity"];
 detail:string;
 immediateAction?:string;
 guestOwner:string;
 opsOwner:string;
 containment?:boolean;
 roomId?:string;
 location?:string;
 blockedUnitIds?:string[];
}

function validateCreate(input:CreateGuestCaseInput){
 if(text(input.guest).length<2)throw new Error("Guest name is required.");
 if(!text(input.reservationID))throw new Error("A Cloudbeds reservation ID is required for a guest case.");
 if(!text(input.category)||text(input.detail).length<3)throw new Error("Guest case category and observable detail are required.");
 if(text(input.category)==="No-show")throw new Error("No-show cases are Cloudbeds source-owned and must be created by the canonical Front Desk no-show detector.");
 if(!text(input.guestOwner)||!text(input.opsOwner))throw new Error("Guest owner and operational owner are required.");
 if(!["low","medium","high","critical"].includes(input.severity))throw new Error("Guest case severity is invalid.");
}

async function mutateHouse(actor:string,updater:(state:RuntimeState)=>{state:RuntimeState;caseRecord:GuestCase},eventForRecord:(row:GuestCase)=>CommitEvent){
 for(let attempt=0;attempt<5;attempt++){
  const doc=await getSharedDocument("house"),current=stateFrom(doc?.state);
  if(!current)throw new Error("House operating state is unavailable.");
  const result=updater(current),saved=await saveSharedDocuments([{scope:"house",state:result.state,expectedRevision:doc?.revision||0}],actor,[eventForRecord(result.caseRecord)]);
  if(saved.ok)return result.caseRecord;
 }
 throw new Error("Guest care state changed on another device. Try again.");
}

function guestEvent(caseRecord:GuestCase,eventType:string,user:StoredUser,payload:Record<string,unknown>):CommitEvent{
 return{propertyId:PROPERTY_ID,eventType,source:"GUEST_RECOVERY",sourceRef:caseRecord.id,entityType:"GUEST_CASE",entityId:caseRecord.id,actor:user.displayName,correlationId:caseRecord.id,payload:{actorUserId:user.id,reservationID:caseRecord.reservationID||null,guest:caseRecord.guest,status:caseRecord.status,guestOutcome:caseRecord.guestOutcome||"UNKNOWN",operationalOutcome:caseRecord.operationalOutcome||"UNCONFIRMED",...payload}};
}
async function projectSavedCase(caseRecord:GuestCase){
 try{await getRequirementQueue();return caseRecord;}
 catch{return{...caseRecord,projectionWarning:"Guest care and permanent history are saved. Requirement projection is temporarily unavailable."};}
}

export async function listGuestCases(){
 const doc=await getSharedDocument("house"),state=stateFrom(doc?.state);
 if(!state)throw new Error("House operating state is unavailable.");
 return state.guestCases;
}

export async function createGuestCase(input:CreateGuestCaseInput,user:StoredUser){
 validateCreate(input);
 const stamp=new Date().toISOString(),isBedBug=text(input.category)==="Bed Bugs";
 const row:GuestCase={id:`GI-${randomUUID()}`,time:stamp,guest:text(input.guest),reservationID:text(input.reservationID),category:text(input.category),severity:isBedBug?"critical":input.severity,detail:text(input.detail),immediateAction:text(input.immediateAction)||undefined,guestOwner:text(input.guestOwner),opsOwner:isBedBug?"Management":text(input.opsOwner),status:"OPEN",containment:Boolean(input.containment||isBedBug),roomId:text(input.roomId)||undefined,location:text(input.location)||undefined,blockedUnitIds:input.blockedUnitIds,followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",operationalOutcome:"UNCONFIRMED",followUpHistory:[]};
 const saved=await mutateHouse(user.displayName,current=>{const containment=guestContainmentRoomUpdate(row,user.displayName);return{caseRecord:row,state:{...current,rooms:containment?{...current.rooms,[containment.roomId]:containment.status}:current.rooms,roomControls:containment?{...current.roomControls,[containment.roomId]:containment.control}:current.roomControls,guestCases:[row,...current.guestCases]}};},record=>guestEvent(record,"GUEST_CASE_CREATED",user,{category:record.category,severity:record.severity,guestOwner:record.guestOwner,opsOwner:record.opsOwner,containment:Boolean(record.containment)}));
 return projectSavedCase(saved);
}

const eventFor=(action:GuestRecoveryAction)=>action.type==="START_CARE"?"GUEST_CARE_STARTED":action.type==="ROUTE_OPERATIONAL_CAUSE"?"GUEST_OPERATIONAL_CAUSE_ROUTED":action.type==="MARK_OPERATIONAL_RESTORED"?"GUEST_OPERATIONAL_CAUSE_RESTORED":"GUEST_FOLLOW_UP_RECORDED";

export async function actOnGuestCase(id:string,action:GuestRecoveryAction,user:StoredUser){
 if(!text(id))throw new Error("Guest case ID is required.");
 const at=new Date().toISOString();
 const payload:Record<string,unknown>={action:action.type};
 if(action.type==="MARK_OPERATIONAL_RESTORED")Object.assign(payload,{verificationNote:action.note,followUpDue:action.followUpDue,guestRecoveryStillRequired:true});
 if(action.type==="COMPLETE_FOLLOW_UP")Object.assign(payload,{outcome:action.outcome,note:action.note,nextFollowUpDue:action.nextFollowUpDue||null,caseClosed:action.outcome==="RECOVERED"});
 const saved=await mutateHouse(user.displayName,current=>{
  const existing=current.guestCases.find(row=>row.id===id);if(!existing)throw new Error("Guest case not found.");
  if(existing.category==="No-show")throw new Error("No-show cases use the governed Front Desk no-show resolution control, not the guest-recovery lifecycle.");
  const next=applyGuestRecoveryAction(existing,action,user.displayName,at);
  return{caseRecord:next,state:{...current,guestCases:current.guestCases.map(row=>row.id===id?next:row)}};
 },record=>guestEvent(record,eventFor(action),user,payload));
 return projectSavedCase(saved);
}
