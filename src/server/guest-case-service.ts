import {isDeepStrictEqual} from 'node:util';
import {caseAlertKind,prepareCaseAlert,readIntake} from './ops-safety';
import type {Intake} from '@/domain/ops-safety';
import {guestCareDepartures} from "@/server/cloudbeds";
import {readCurrentHouseFields} from './operational-read-projections';
import {createHash,randomUUID} from "node:crypto";
import {applyCaseTransition,currentConduct,type CaseTransition,type CaseMutation} from "@/domain/guest-case-lifecycle";
import {guestContainmentRoomUpdate} from "@/domain/guest-containment";
import {applyGuestRecoveryAction,type GuestRecoveryAction} from "@/domain/guest-recovery";
import {LATE_CHECKOUT_STANDARD_ID} from "@/domain/late-checkout-workflow";
import {applyGuestConductAction,guestConductDefinition,guestConductNotification,guestConductOutcome,guestConductOwner,guestConductRequiredActions,guestConductSeverity,isGuestConductOffense,notificationEvent,type GuestConductAction,type GuestConductOffense} from "@/domain/guest-conduct";
import {operatingDateFor} from "@/domain/operating-day";
import type {GuestCase,RuntimeState} from "@/domain/types";
import {appendOperationalEvent,appendOperationalEventOnce} from "@/server/binding-store";
import {staffPatchInstalled} from './staff-save-patch';
import {commitGuestSafety,beginDeskCollection,getSharedDocument,readHouseForGuestCaseAction,readHouseForVerbalWarning,saveSharedDocument,type StoredUser} from "@/server/house-store";
import {reconcileCreatedGuestCaseRequirements,reconcileRequirements,reconcileClosedGuestCaseRequirements,reconcileVerbalWarningRequirements,guestCandidates} from "@/server/requirement-engine";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";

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
  cashSources:parsed.cashSources??{RECEPTION_DRAWER:0,BAR_DRAWER:0,PETTY_CASH:0},
  payments:parsed.payments??[],
  guestCases:parsed.guestCases??[],
  auditTrail:parsed.auditTrail??[],
  handovers:parsed.handovers??[],
  standardAudits:parsed.standardAudits??[],
 } as RuntimeState;
};

export class PastStayNotConfirmed extends Error {}
async function previousStay(day:string,reservationID:string,expectedName:string|undefined){
 const stay=(await guestCareDepartures(day)).find(row=>row.reservationID===text(reservationID));
 if(!stay||stay.guestName!==text(expectedName))throw new PastStayNotConfirmed("Cloudbeds could not confirm this checked-out guest. Check the original reservation.");
 return {...stay,location:"Checked out · "+day+" · Cloudbeds "+stay.reservationID};
}
export interface CreateGuestCaseInput{
 intake?:Intake;
 checkoutDate?:string;
 requestId?:string;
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

export interface CreateGuestConductInput{
 intake?:Intake;
 requestId?:string;
 checkoutDate?:string;
 guest?:string;
 reservationID:string;
 offense:GuestConductOffense;
 qualifiers?:Record<string,string>;
 detail:string;
 occurredAt:string;
 roomId?:string;
 location?:string;
}

export class GuestCaseFollowUpPending extends Error{
 constructor(public readonly caseRecord:GuestCase){super('Case saved. Required reconciliation or audit confirmation is pending. Retry this same submission to finish; do not log it again.');this.name='GuestCaseFollowUpPending';}
}
const creationEventId=(id:string,type:string)=>{const h=createHash('sha256').update(JSON.stringify([PROPERTY_ID,id,type])).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;};
async function finishCreation(row:GuestCase,finish:()=>Promise<void>){try{await finish();return row}catch{throw new GuestCaseFollowUpPending(row)}}

function validateCreate(input:CreateGuestCaseInput){
 if(text(input.category)==='Cleaning obstruction')throw new Error('Use the canonical Cleaning work obstruction control.');
 if(text(input.guest).length<2)throw new Error("Guest name is required.");
 if(!text(input.reservationID))throw new Error("A Cloudbeds reservation ID is required for a guest case.");
 if(!text(input.category)||text(input.detail).length<3)throw new Error("Guest case category and observable detail are required.");
 if(["Guest Conduct & Safety","Guest behavior"].includes(text(input.category)))throw new Error("Use the governed offense-first conduct reporting control.");
 if(text(input.category)==="No-show")throw new Error("No-show cases are Cloudbeds source-owned and must be created by the canonical Front Desk no-show detector.");
 if(!text(input.guestOwner)||!text(input.opsOwner))throw new Error("Guest owner and operational owner are required.");
 if(!["low","medium","high","critical"].includes(input.severity))throw new Error("Guest case severity is invalid.");
}

async function mutateHouse(actor:string,updater:(state:RuntimeState)=>{state:RuntimeState;caseRecord:GuestCase},focus?:{kind:'warning'|'closure'|'creation';id:string},safety?:{user:StoredUser;creation:boolean}){
 for(let attempt=0;attempt<5;attempt++){
  const focused=focus?.kind==='warning'?await readHouseForVerbalWarning(focus.id)
   :focus?.kind==='closure'?await readHouseForGuestCaseAction(focus.id):undefined;
  const creation=attempt===0&&focus?.kind==='creation'&&staffPatchInstalled()?await beginDeskCollection('guestCases'):null;
  const doc=focused?focused.document:creation?.document??await getSharedDocument("house"),current=stateFrom(doc?.state);
  if(!current)throw new Error("House operating state is unavailable.");
  const result=updater(current);if(result.state===current)return result.caseRecord;
  if(safety&&result.caseRecord.status!=='RESOLVED'&&(caseAlertKind(result.caseRecord)||safety.creation&&result.caseRecord.intake?.alertId)){
   // A partial collection update cannot publish the alert atomically. Retry on the full document.
   if(creation||focused)continue;
   if(!doc)throw Error('House operating state is unavailable.');
   const notice=await prepareCaseAlert(result.caseRecord,safety.user,safety.creation);
   if((await commitGuestSafety(doc,result.state,notice,safety.user)).ok)return result.caseRecord;
   continue;
  }
  if(creation){
   // Containment and room controls are multi-field changes. Rebuild them
   // against a full canonical read instead of sending a partial update.
   if(result.state.rooms!==current.rooms||result.state.roomControls!==current.roomControls)continue;
   if((await creation.save(result.state.guestCases,actor))?.ok)return result.caseRecord;
   continue;
  }
  // Keep the legacy normalizer when it supplies a missing collection/default.
  const canonical=doc?.state as Partial<RuntimeState>|undefined;
  const saved=focused&&canonical&&Object.keys(current).every(key=>current[key as keyof RuntimeState]===canonical[key as keyof RuntimeState])
   ?await focused.save(result.caseRecord,actor):await saveSharedDocument("house",result.state,doc?.revision||0,actor);
  if(saved.ok)return result.caseRecord;
 }
 throw new Error("Guest care state changed on another device. Try again.");
}

async function reconcileAndRecord(caseRecord:GuestCase,eventType:string,user:StoredUser,payload:Record<string,unknown>){
 await reconcileRequirements();
 await appendOperationalEvent({propertyId:PROPERTY_ID,eventType,source:"GUEST_RECOVERY",sourceRef:caseRecord.id,entityType:"GUEST_CASE",entityId:caseRecord.id,actor:user.displayName,correlationId:caseRecord.id,payload:{reservationID:caseRecord.reservationID||null,guest:caseRecord.guest,status:caseRecord.status,guestOutcome:caseRecord.guestOutcome||"UNKNOWN",operationalOutcome:caseRecord.operationalOutcome||"UNCONFIRMED",...(caseRecord.category==="Late checkout"?{standardId:LATE_CHECKOUT_STANDARD_ID}:{}),...payload}});
}

export async function listGuestCases(){
 const doc=await readCurrentHouseFields(["guestCases"]),state=stateFrom(doc?.state);
 if(!state)throw new Error("House operating state is unavailable.");
 return state.guestCases;
}

export async function createGuestCase(input:CreateGuestCaseInput,user:StoredUser){
 if(input.checkoutDate!==undefined){
  if(text(input.category)!=="Complaint"||input.containment||input.blockedUnitIds?.length)throw Error("Use a complaint or a conduct report for a checked-out guest.");
  const past=await previousStay(input.checkoutDate,input.reservationID,input.guest);
  input={...input,guest:past.guestName,roomId:undefined,location:past.location,immediateAction:past.location};
 }
 validateCreate(input);
 const intake=readIntake(input.intake);
 if(input.requestId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.requestId))throw new Error('Invalid guest case submission identity.');
 const stamp=new Date().toISOString(),isBedBug=text(input.category)==="Bed Bugs";
 const row:GuestCase={intake,filedBy:user.displayName,filedByUserId:user.id,id:`GI-${randomUUID()}`,time:stamp,guest:text(input.guest),reservationID:text(input.reservationID),category:text(input.category),severity:isBedBug?"critical":input.severity,detail:text(input.detail),immediateAction:text(input.immediateAction)||undefined,guestOwner:text(input.guestOwner),opsOwner:isBedBug?"Management":text(input.opsOwner),status:"OPEN",containment:Boolean(input.containment||isBedBug),roomId:text(input.roomId)||undefined,location:text(input.location)||undefined,blockedUnitIds:input.blockedUnitIds,followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",operationalOutcome:"UNCONFIRMED",followUpHistory:[]};
 if(input.requestId)row.id=`GI-${createHash('sha256').update(JSON.stringify([PROPERTY_ID,user.id,input.requestId])).digest('hex').slice(0,32)}`;
 const saved=await mutateHouse(user.displayName,current=>{const prior=current.guestCases.find(r=>r.id===row.id);if(prior){for(const key of ['intake','guest','reservationID','category','severity','detail','immediateAction','guestOwner','opsOwner','containment','roomId','location','blockedUnitIds'] as const)if(!isDeepStrictEqual(prior[key],row[key]))throw new Error('This submission is already saved with different facts. Open the existing case.');return{caseRecord:prior,state:current};}const containment=guestContainmentRoomUpdate(row,user.displayName);return{caseRecord:row,state:{...current,rooms:containment?{...current.rooms,[containment.roomId]:containment.status}:current.rooms,roomControls:containment?{...current.roomControls,[containment.roomId]:containment.control}:current.roomControls,guestCases:[row,...current.guestCases]}};},row.containment||row.blockedUnitIds?.length||caseAlertKind(row)||intake?.alertId?undefined:{kind:'creation',id:row.id},{user,creation:true});
 return finishCreation(saved,async()=>{
  if(staffPatchInstalled()&&!saved.containment&&!saved.blockedUnitIds?.length)await reconcileCreatedGuestCaseRequirements(saved.id);
  else await reconcileRequirements();
  await appendOperationalEventOnce({id:creationEventId(saved.id,'GUEST_CASE_CREATED'),propertyId:PROPERTY_ID,eventType:'GUEST_CASE_CREATED',source:'GUEST_RECOVERY',sourceRef:saved.id,entityType:'GUEST_CASE',entityId:saved.id,actor:user.displayName,correlationId:saved.id,payload:{reservationID:saved.reservationID,guest:saved.guest,createdAt:saved.time,status:'OPEN',guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',category:saved.category,severity:saved.severity,guestOwner:saved.guestOwner,opsOwner:saved.opsOwner,containment:Boolean(saved.containment)}},saved===row?'new-operation':'creation');
 });
}

function validateConduct(input:CreateGuestConductInput){
 if(!text(input.reservationID))throw new Error("A Cloudbeds reservation ID is required for a conduct incident.");
 if(!isGuestConductOffense(input.offense))throw new Error("A governed conduct offense is required.");
 if(text(input.detail).length<3)throw new Error("Observable incident facts are required.");
 if(input.requestId&&!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input.requestId))throw Error('Invalid submission identity.');
 if(!input.occurredAt&&input.intake?.happened.precision==='unknown'&&input.requestId)return;
 if(!/^\d{4}-\d{2}-\d{2}T/.test(input.occurredAt)||!Number.isFinite(Date.parse(input.occurredAt)))throw new Error("A precise occurrence date and time are required.");
}

export async function createGuestConductCase(input:CreateGuestConductInput,user:StoredUser){
 const intake=readIntake(input.intake);
 validateConduct({...input,intake});
 const occurredAt=input.occurredAt?new Date(input.occurredAt).toISOString():'';
 if(intake&&(intake.happened.at||'')!==occurredAt)throw Error('Check the incident time.');
 const past=input.checkoutDate!==undefined?await previousStay(input.checkoutDate,input.reservationID,input.guest):null;
 if(past&&occurredAt){
  const occurred=new Date(input.occurredAt);
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City"}).format(occurred);
  if(day<past.checkIn||day>past.checkOut||occurred.getTime()>Date.now())throw new PastStayNotConfirmed("Choose an incident time during the original stay in Mexico City.");
 }
 if(past)input={...input,roomId:undefined,location:past.location};
 const stay=past??(await getCanonicalCloudbedsToday()).data.inHouse.find(row=>row.reservationID===text(input.reservationID)&&row.status.toLowerCase()==="checked_in");
 if(!stay)throw new Error("The conduct incident must be linked to a current canonical Cloudbeds stay.");
 const createdAt=new Date().toISOString(),definition=guestConductDefinition(input.offense),level=definition.level,owner=guestConductOwner(level);
 const saved=await mutateHouse(user.displayName,current=>{
  const previousIncidentIds=current.guestCases.filter(row=>row.conduct?.reservationID===text(input.reservationID)).map(row=>row.id);
  const id=`GI-${createHash("sha256").update(JSON.stringify([PROPERTY_ID,text(input.reservationID),input.offense,occurredAt||[user.id,input.requestId],text(input.detail)])).digest("hex").slice(0,32)}`;
  const duplicate=current.guestCases.find(row=>row.id===id);if(duplicate)return{caseRecord:duplicate,state:current};
  const row:GuestCase={intake,filedBy:user.displayName,filedByUserId:user.id,id,time:createdAt,guest:stay.guestName,reservationID:text(input.reservationID),category:"Guest Conduct & Safety",severity:guestConductSeverity(level),detail:text(input.detail),immediateAction:level===null?"MANAGEMENT REVIEW REQUIRED":`POLICY LEVEL ${level} · ${guestConductRequiredActions(level)[0]}`,guestOwner:owner,opsOwner:owner,status:"OPEN",roomId:text(input.roomId)||undefined,location:text(input.location)||undefined,followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",operationalOutcome:"UNCONFIRMED",followUpHistory:[],conduct:{...((level??0)>=3?{restrictionReview:true as const}:{}),propertyId:PROPERTY_ID,reservationID:text(input.reservationID),offense:input.offense,offenseLabel:definition.label,qualifiers:Object.fromEntries(Object.entries(input.qualifiers||{}).map(([key,value])=>[key,text(value)]).filter(([,value])=>Boolean(value))),policyLevel:level,classificationState:level===null?"MANAGEMENT_REVIEW_REQUIRED":"POLICY_ASSIGNED",description:text(input.detail),reportingActor:{id:user.id,displayName:user.displayName},occurredAt,createdAt,managementNotification:guestConductNotification(level),requiredActions:[...guestConductRequiredActions(level)],evidenceReferences:[],witnessReferences:[],actionsTaken:[],outcome:guestConductOutcome(level),previousIncidentIds,blacklistReview:"NOT_REQUIRED",futureManagementNotification:level!==null&&level>=3?notificationEvent():undefined}};
  return{caseRecord:row,state:{...current,guestCases:[row,...current.guestCases]}};
 },undefined,{user,creation:true});
 const conduct=saved.conduct;if(!conduct)throw new Error("Guest conduct incident persistence failed.");
 return finishCreation(saved,async()=>{
 await reconcileRequirements();
 const record=(eventType:string,payload:Record<string,unknown>)=>appendOperationalEventOnce({id:creationEventId(saved.id,eventType),propertyId:PROPERTY_ID,eventType,source:'GUEST_CONDUCT',sourceRef:saved.id,entityType:'GUEST_CASE',entityId:saved.id,personId:user.id,actor:user.displayName,correlationId:saved.id,payload:{...payload,createdAt:conduct.createdAt,reportingActor:conduct.reportingActor}});
 await record('GUEST_CONDUCT_INCIDENT_CREATED',{guestCaseId:saved.id,reservationID:saved.reservationID,policyLevel:conduct.policyLevel,offense:conduct.offense,occurredAt:conduct.occurredAt,managementNotification:conduct.managementNotification,classificationState:conduct.classificationState});
 if(conduct.policyLevel!==null&&conduct.policyLevel>=3)await record('GUEST_CONDUCT_MANAGEMENT_NOTIFICATION_REQUIRED',{guestCaseId:saved.id,reservationID:saved.reservationID,policyLevel:conduct.policyLevel,offense:conduct.offense,occurredAt:conduct.occurredAt,createdAt:conduct.createdAt,transport:'UNSPECIFIED'});
 else if(conduct.managementNotification!=='FRONT_DESK')await record('GUEST_CONDUCT_MANAGEMENT_REVIEW_REQUIRED',{guestCaseId:saved.id,reservationID:saved.reservationID,policyLevel:conduct.policyLevel,offense:conduct.offense,occurredAt:conduct.occurredAt,createdAt:conduct.createdAt});
 });
}

function matchingCase(cases:GuestCase[],id:string){
 const matches=cases.filter(row=>row.id===id);
 if(matches.length>1)throw new Error('More than one record has this case ID. The case could not be changed.');
 return matches[0];
}

export async function actOnGuestConductCase(id:string,action:CaseTransition,user:StoredUser,mutation:CaseMutation){
 if(!text(id))throw new Error("Guest case ID is required.");
 const at=new Date().toISOString();let changed=false;
 const tools=action.type==="RECLASSIFY_CASE"?(await getSharedDocument("tools"))?.state:null;
 const saved=await mutateHouse(user.displayName,current=>{
  const existing=matchingCase(current.guestCases,id);if(!existing)throw new Error("Guest conduct incident not found.");
  if(existing.cleaningObstruction)throw new Error('Use the Cleaning obstruction investigation control; generic case actions cannot release its physical block.');
  const next=applyCaseTransition(existing,action,mutation,{id:user.id,displayName:user.displayName},at);
  if(action.type==="RECLASSIFY_CASE"){
   const before=guestCandidates(existing,(tools||{}) as import("@/domain/tools").ToolsState).map(x=>x.key).sort();
   const after=guestCandidates(next,(tools||{}) as import("@/domain/tools").ToolsState).map(x=>x.key).sort();
   if(JSON.stringify(before)!==JSON.stringify(after))throw new Error("Classification changes the published Standard obligations. Explicit obligation reconciliation is required before this transition; nothing was changed.");
  }
  if(next!==existing&&next.conduct&&(next.conduct.policyLevel??0)>=3&&['CLASSIFY','RECLASSIFY_CASE','REOPEN_CASE'].includes(action.type))next.conduct={...next.conduct,restrictionReview:true};
  if(next===existing){changed=false;return{caseRecord:existing,state:current};}changed=true;
  return{caseRecord:next,state:{...current,guestCases:current.guestCases.map(row=>row.id===id?next:row)}};
 },action.type==='RECORD_VERBAL_WARNING'?{kind:'warning',id}:undefined,
 ['CLASSIFY','RECLASSIFY_CASE','REOPEN_CASE'].includes(action.type)?{user,creation:false}:undefined);
 if(action.type==='RECORD_VERBAL_WARNING'){
  return finishCreation(saved,async()=>{
   await reconcileVerbalWarningRequirements(saved.id);
   const entry=saved.lifecycleHistory?.find(row=>row.operationId===mutation.operationId);
   // Pre-deployment history used a random audit ID. Never synthesize a second
   // audit for it or infer its original facts from a later case version.
   if(!entry?.warningAudit)return;
   const event={
    id:creationEventId(saved.id,JSON.stringify([action.type,entry.operationId])),occurredAt:entry.at,
    propertyId:PROPERTY_ID,eventType:'GUEST_CONDUCT_RECORD_VERBAL_WARNING',source:'GUEST_CONDUCT',sourceRef:saved.id,
    entityType:'GUEST_CASE',entityId:saved.id,personId:entry.actorId,actor:entry.actorName,correlationId:saved.id,
    payload:{guestCaseId:saved.id,operationId:entry.operationId,policyLevel:entry.to.level,offense:entry.to.offense,outcome:entry.to.outcome,...entry.warningAudit},
   };
   await appendOperationalEventOnce(event,changed?'new-operation':'replayed-operation');
  });
 }
 await reconcileRequirements();
 if(!changed)return saved;
 await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:`GUEST_CONDUCT_${action.type}`,source:"GUEST_CONDUCT",sourceRef:saved.id,entityType:"GUEST_CASE",entityId:saved.id,personId:user.id,actor:user.displayName,correlationId:saved.id,payload:{guestCaseId:saved.id,reservationID:saved.reservationID,policyLevel:saved.conduct?.policyLevel??null,offense:saved.conduct?.offense,occurredAt:saved.conduct?.occurredAt,outcome:saved.conduct?.outcome,blacklistReview:saved.conduct?.blacklistReview}});
 if(["CLASSIFY","RECLASSIFY_CASE","REOPEN_CASE"].includes(action.type)&&currentConduct(saved)&&(saved.conduct?.policyLevel??0)>=3)await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_CONDUCT_MANAGEMENT_NOTIFICATION_REQUIRED",source:"GUEST_CONDUCT",sourceRef:saved.id,entityType:"GUEST_CASE",entityId:saved.id,personId:user.id,actor:user.displayName,correlationId:saved.id,payload:{guestCaseId:saved.id,reservationID:saved.reservationID,policyLevel:saved.conduct?.policyLevel,offense:saved.conduct?.offense,occurredAt:saved.conduct?.occurredAt,createdAt:saved.conduct?.createdAt,transport:"UNSPECIFIED"}});
 else if(["CLASSIFY","RECLASSIFY_CASE","REOPEN_CASE"].includes(action.type)&&currentConduct(saved)&&saved.conduct?.policyLevel===2)await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_CONDUCT_MANAGEMENT_REVIEW_REQUIRED",source:"GUEST_CONDUCT",sourceRef:saved.id,entityType:"GUEST_CASE",entityId:saved.id,personId:user.id,actor:user.displayName,correlationId:saved.id,payload:{guestCaseId:saved.id,reservationID:saved.reservationID,policyLevel:saved.conduct?.policyLevel,offense:saved.conduct?.offense,occurredAt:saved.conduct?.occurredAt,createdAt:saved.conduct?.createdAt}});
 return saved;
}

const eventFor=(action:GuestRecoveryAction)=>action.type==="CLOSE_GUEST_CASE"?"GUEST_CASE_CLOSED":action.type==="START_CARE"?"GUEST_CARE_STARTED":action.type==="ROUTE_OPERATIONAL_CAUSE"?"GUEST_OPERATIONAL_CAUSE_ROUTED":action.type==="MARK_OPERATIONAL_RESTORED"?"GUEST_OPERATIONAL_CAUSE_RESTORED":"GUEST_FOLLOW_UP_RECORDED";

export async function actOnGuestCase(id:string,action:GuestRecoveryAction,user:StoredUser,mutation?:CaseMutation){
 if(!text(id))throw new Error("Guest case ID is required.");
 const at=new Date().toISOString();
 const saved=await mutateHouse(user.displayName,current=>{
  const existing=matchingCase(current.guestCases,id);if(!existing)throw new Error("Guest case not found.");
  if(existing.cleaningObstruction)throw new Error('Use the Cleaning obstruction investigation control; generic case actions cannot release its physical block.');
  if(currentConduct(existing))throw new Error("Conduct evidence is protected. Use the explicit conduct lifecycle controls.");
  if(existing.category==="No-show")throw new Error("No-show cases use the governed Front Desk no-show resolution control, not the guest-recovery lifecycle.");
  const governed=action.type==="CLOSE_GUEST_CASE"||existing.category==="Safety"||existing.category==="Guest behavior"||Boolean(existing.lifecycleHistory?.length);
  if(governed&&!mutation)throw new Error("Expected case version is required.");
  const next=mutation?applyCaseTransition(existing,action,mutation,{id:user.id,displayName:user.displayName},at):applyGuestRecoveryAction(existing,action,user.displayName,at);
  if(next===existing)return{caseRecord:existing,state:current};
  return{caseRecord:next,state:{...current,guestCases:current.guestCases.map(row=>row.id===id?next:row)}};
 },action.type==='CLOSE_GUEST_CASE'?{kind:'closure',id}:undefined);
 const payload:Record<string,unknown>={action:action.type};
 if(action.type==="CLOSE_GUEST_CASE"&&mutation){
  await reconcileClosedGuestCaseRequirements(saved.id);
  await appendOperationalEventOnce({id:creationEventId(saved.id,mutation.operationId),propertyId:PROPERTY_ID,eventType:"GUEST_CASE_CLOSED",source:"GUEST_RECOVERY",sourceRef:saved.id,entityType:"GUEST_CASE",entityId:saved.id,personId:user.id,actor:user.displayName,correlationId:saved.id,payload:{action:action.type,outcome:action.outcome,note:action.note,caseClosed:true,actorId:user.id}});
  return saved;
 }
 if(action.type==="MARK_OPERATIONAL_RESTORED")Object.assign(payload,{verificationNote:action.note,followUpDue:action.followUpDue,guestRecoveryStillRequired:true});
 if(action.type==="COMPLETE_FOLLOW_UP")Object.assign(payload,{outcome:action.outcome,note:action.note,nextFollowUpDue:action.nextFollowUpDue||null,caseClosed:action.outcome==="RECOVERED"});
 await reconcileAndRecord(saved,eventFor(action),user,payload);
 return saved;
}
