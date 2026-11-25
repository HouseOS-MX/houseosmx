import {randomUUID} from "node:crypto";
import {guestCaseEvidenceLabel} from "@/domain/no-show-presentation";
import {closeRoutineLateCheckout,routineLateCheckout,LATE_CHECKOUT_STANDARD_ID} from "@/domain/late-checkout-workflow";
import {CloudbedsUnavailableError} from "@/server/cloudbeds-request";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import type {GuestCase,RuntimeState,TaskInstance} from "@/domain/types";
import type {ToolsState} from "@/domain/tools";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getCloudbedsFrontDeskArrivalWindow} from "@/server/cloudbeds-front-desk-source";
import {getSharedDocument,saveSharedDocument,saveFrontDeskHouseChanges} from "@/server/house-store";
import {listAllRequirements,appendOperationalEvent} from "@/server/binding-store";
import {reconcileRequirementsWithReadiness} from "@/server/requirement-engine";
import {closingVariance,currentAssignments,detectRoomMoves,lateCheckoutSignals,type AssignmentRecord,type ClosingReconciliationRecord,type LateCheckoutOverride} from "@/domain/front-desk-live-controls";
import {mergeNoShowSource,newNoShowCaseControl,noShowSourceObservation,type NoShowCaseControl} from "@/domain/front-desk-no-show";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const ASSIGNMENT_SCOPE="frontdesk-assignment-history";
const latePrefix="FD-AUTO-LATE-",noShowPrefix="FD-AUTO-NOSHOW-",movePrefix="FD-AUTO-MOVE-";
const localClock=()=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());
const nowMinute=()=>{const [h,m]=localClock().split(":").map(Number);return h*60+m;};
const minute=(clock:string)=>{const [h,m]=clock.split(":").map(Number);return h*60+m;};
const audit=(record:string)=>({id:`AU-FD-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,time:localClock(),type:"FRONT_DESK_AUTOMATION",actor:"SYSTEM · Front Desk controls",record,occurredAt:new Date().toISOString(),source:"HOUSE_OS"});
const safe=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const safeTools=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
const standardLive=(tools:Partial<ToolsState>,id:string)=>Boolean((tools.standards||[]).find(row=>row.id===id&&row.status==="PUBLISHED"&&row.execution?.enabled));
const caseOpen=(row:GuestCase)=>row.status!=="RESOLVED";
const closingTaskId=(date:string)=>`frontdesk-closing-source-${date}`;

async function saveHouse(mutator:(state:RuntimeState)=>RuntimeState){const requestId=randomUUID();for(let attempt=0;attempt<4;attempt++){const doc=await getSharedDocument("house");if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))return null;const current=doc.state as RuntimeState;const next=mutator(current);if(next===current)return current;const saved=await saveFrontDeskHouseChanges(doc,next,requestId);if(saved.ok)return next;}throw new Error("Front Desk automation could not save House state after concurrent changes.");}
async function saveAssignments(next:Record<string,AssignmentRecord>){for(let attempt=0;attempt<4;attempt++){const doc=await getSharedDocument(ASSIGNMENT_SCOPE);const state=safe(doc?.state);const prior=safe(state.assignments) as Record<string,AssignmentRecord>;const saved=await saveSharedDocument(ASSIGNMENT_SCOPE,{assignments:next},doc?.revision||0,"SYSTEM · Front Desk controls");if(saved.ok)return prior;}throw new Error("Front Desk assignment history changed concurrently.");}
function normalizeLateOverrides(value:unknown){const raw=safe(value);const out:Record<string,LateCheckoutOverride>={};for(const [key,row] of Object.entries(raw)){const item=safe(row);const checkoutMinute=typeof item.checkoutMinute==="number"&&Number.isFinite(item.checkoutMinute)?item.checkoutMinute:undefined;out[key]={checkoutMinute};}return out;}
function normalizeClosing(value:unknown):ClosingReconciliationRecord|null{const row=safe(value);const values=[row.cloudbedsCardTotal,row.terminalTotal,row.expectedCash,row.countedCash];if(values.some(value=>typeof value!=="number"||!Number.isFinite(value)))return null;const date=typeof row.date==="string"?row.date:"";const submittedAt=typeof row.submittedAt==="string"?row.submittedAt:"";const submittedBy=typeof row.submittedBy==="string"?row.submittedBy:"Front Desk";if(!date||!submittedAt)return null;return{date,cloudbedsCardTotal:Number(row.cloudbedsCardTotal),terminalTotal:Number(row.terminalTotal),expectedCash:Number(row.expectedCash),countedCash:Number(row.countedCash),submittedAt,submittedBy};}
function autoCase(input:{id:string;guest:string;category:string;detail:string;opsOwner:string;roomId?:string;location?:string;reservationID?:string;blockedUnitIds?:string[];noShow?:NoShowCaseControl}):GuestCase{return{id:input.id,time:new Date().toISOString(),guest:input.guest,category:input.category,severity:"medium",detail:input.detail,immediateAction:`AUTO_DETECTED · ${input.category}`,guestOwner:"Reception",opsOwner:input.opsOwner,status:"OPEN",containment:false,roomId:input.roomId,location:input.location,reservationID:input.reservationID,blockedUnitIds:input.blockedUnitIds,followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",noShow:input.noShow};}

export async function runFrontDeskAutomation(){
  const [houseDoc,toolsDoc,today,arrivalWindow]=await Promise.all([getSharedDocument("house"),getSharedDocument("tools"),getCanonicalCloudbedsToday(),getCloudbedsFrontDeskArrivalWindow(7)]);
  if(!houseDoc?.state||typeof houseDoc.state!=="object"||Array.isArray(houseDoc.state))return{ok:false,reason:"House state unavailable"};
  if(today.sync.freshness!=="LIVE")throw new CloudbedsUnavailableError(0,false);
  const runtime=houseDoc.state as RuntimeState,tools=safeTools(toolsDoc?.state),snapshot=today.data;
  const lateStandard=standardLive(tools,"std-frontdesk-late-checkout"),noShowStandard=standardLive(tools,"std-frontdesk-noshow"),moveStandard=standardLive(tools,"std-frontdesk-room-move-turnover"),closingStandard=standardLive(tools,"std-frontdesk-closing");

  const lateDoc=await getSharedDocument(`frontdesk-late-checkout-${runtime.operatingDate}`);
  const overrides=normalizeLateOverrides(lateDoc?.state);
  const late=lateStandard?lateCheckoutSignals({departures:snapshot.departures,inHouse:snapshot.inHouse,operatingDate:snapshot.date,nowMinute:nowMinute(),normalCheckoutMinute:minute(apapacho.operatingRhythm.checkout),overrides}):[];
  const lateIds=new Set(late.map(subject=>`${latePrefix}${snapshot.date}-${subject.key}`));

  const noShowObservations=noShowStandard?arrivalWindow.arrivals.map(stay=>({stay,observation:noShowSourceObservation(stay,runtime.operatingDate,arrivalWindow.asOf)})).filter((row):row is {stay:typeof row.stay;observation:NonNullable<typeof row.observation>}=>Boolean(row.observation)):[];
  const noShowIds=new Set(noShowObservations.map(row=>`${noShowPrefix}${row.stay.reservationID}`));
  const arrivalByReservation=new Map(arrivalWindow.arrivals.map(stay=>[stay.reservationID,stay]));

  const observed=currentAssignments(snapshot.inHouse,new Date().toISOString());
  const assignmentDoc=await getSharedDocument(ASSIGNMENT_SCOPE);const priorState=safe(assignmentDoc?.state);const prior=safe(priorState.assignments) as Record<string,AssignmentRecord>;
  const moves=moveStandard?detectRoomMoves(prior,observed):[];
  for(let attempt=0;attempt<4;attempt++){const doc=attempt===0?assignmentDoc:await getSharedDocument(ASSIGNMENT_SCOPE);const saved=await saveSharedDocument(ASSIGNMENT_SCOPE,{assignments:observed},doc?.revision||0,"SYSTEM · Front Desk controls");if(saved.ok)break;if(attempt===3)throw new Error("Could not update Front Desk assignment baseline.");}

  const closingDoc=await getSharedDocument(`frontdesk-closing-${runtime.operatingDate}`);const closing=normalizeClosing(closingDoc?.state);
  const result=closing?closingVariance(closing):null;

  let created=0,resolved=0,moveCreated=0,closingChanged=false;
  let lateEvents:Array<{row:GuestCase;eventType:string}>=[];
  await saveHouse(state=>{
    lateEvents=[];
    let changed=false;const cases=[...state.guestCases];const tasks=[...state.tasks];const audits=[] as ReturnType<typeof audit>[];
    const ensure=(row:GuestCase)=>{const index=cases.findIndex(item=>item.id===row.id);if(index<0){cases.unshift(row);created++;changed=true;audits.push(audit(`${row.category} · ${row.guest} · source condition detected`));if(row.category==="Late checkout")lateEvents.push({row,eventType:"LATE_CHECKOUT_DETECTED"});}else if(cases[index].status==="RESOLVED"){
      // Do not overwrite material flags or operator evidence with detector defaults.
      if(row.category==="Late checkout"){
        if(!routineLateCheckout(cases[index]))return;
        cases[index]={...cases[index],status:"OPEN",followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",followUpNote:undefined,guestOutcomeAt:undefined,guestOutcomeBy:undefined,lifecycleVersion:(cases[index].lifecycleVersion??0)+1};
        lateEvents.push({row:cases[index],eventType:"LATE_CHECKOUT_REOPENED"});
      }else cases[index]={...cases[index],...row,status:"OPEN"};
      changed=true;audits.push(audit(`${row.category} · ${row.guest} · source condition reopened`));}};
    for(const subject of late){const stay=subject.current||subject.departure;const unit=stay.assignedRooms[0];const mapped=unit?mapCloudbedsUnit(unit.roomID,unit.roomName):null;const id=`${latePrefix}${snapshot.date}-${subject.key}`;ensure(autoCase({id,guest:stay.guestName,category:"Late checkout",reservationID:stay.reservationID,roomId:mapped?.houseRoomId||undefined,location:mapped?.houseRoomNumber?`Room ${String(mapped.houseRoomNumber).padStart(2,"0")}${mapped.bedNumber?` · Bed ${mapped.bedNumber}`:""}`:unit?.roomName,opsOwner:"Reception",detail:`Cloudbeds shows the scheduled departure still checked in after the effective checkout time. Confirm extension/override truth, contact the guest, and protect physical turnover before release.`}));}
    for(const {stay,observation} of noShowObservations){
      const unit=stay.assignedRooms[0],mapped=unit?mapCloudbedsUnit(unit.roomID,unit.roomName):null,id=`${noShowPrefix}${stay.reservationID}`,index=cases.findIndex(item=>item.id===id),existing=index>=0?cases[index]:undefined;
      const control=existing?.noShow?mergeNoShowSource(existing.noShow,observation):newNoShowCaseControl(observation);
      const pathLabel=control.path==="UNDETERMINED"?"reservation length unavailable":control.path==="ONE_NIGHT"?"one-night booking":`${control.nights} nights`;
      const detail=observation.detectionKind==="EXPLICIT_NO_SHOW"?`Cloudbeds explicitly reports this reservation as no-show · ${pathLabel}. Resolve guest contact, payment, inventory and truthful reservation outcomes under the published No-show Standard. House OS never charges or mutates the PMS automatically.`:`The Cloudbeds check-in date has passed and the recorded reservation status is not checked in, checked out or cancelled · ${pathLabel}. This is not proof of physical absence. Review arrival or extension history, then explicitly resolve guest contact, payment, inventory and reservation outcomes.`;
      const next=autoCase({id,guest:stay.guestName,category:"No-show",reservationID:stay.reservationID,roomId:mapped?.houseRoomId||undefined,location:mapped?.houseRoomNumber?`Room ${String(mapped.houseRoomNumber).padStart(2,"0")}${mapped.bedNumber?` · Bed ${mapped.bedNumber}`:""}`:unit?.roomName,opsOwner:"Reception",detail,noShow:control});
      if(index<0){cases.unshift(next);created++;changed=true;audits.push(audit(`${guestCaseEvidenceLabel(next)} · ${stay.guestName} · ${observation.detectionKind} · ${pathLabel} · governed resolution opened`));}
      else if(existing&&existing.status!=="RESOLVED"&&(JSON.stringify(existing.noShow)!==JSON.stringify(control)||existing.detail!==detail)){cases[index]={...existing,...next,status:existing.status,noShow:control};changed=true;}
    }
    for(const move of moves){const mapped=mapCloudbedsUnit(move.oldUnit.roomID,move.oldUnit.roomName);if(!mapped.houseRoomId)continue;const newLabel=move.newUnits.map(unit=>unit.roomName).join(", ");const id=`${movePrefix}${move.reservationID}-${move.oldUnit.roomID}-${snapshot.date}`;const row=autoCase({id,guest:move.guestName,category:"Room move turnover",reservationID:move.reservationID,roomId:mapped.houseRoomId,location:`Room ${String(mapped.houseRoomNumber).padStart(2,"0")}${mapped.bedNumber?` · Bed ${mapped.bedNumber}`:""}`,opsOwner:"Cleaning",blockedUnitIds:[move.oldUnit.roomID],detail:`Cloudbeds assignment moved from ${move.oldUnit.roomName} to ${newLabel}. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.`});const before=cases.length;ensure(row);if(cases.length>before)moveCreated++;}
    for(let i=0;i<cases.length;i++){
      const row=cases[i];if(!caseOpen(row))continue;
      if(lateStandard&&row.id.startsWith(latePrefix)&&!lateIds.has(row.id)&&routineLateCheckout(row)){cases[i]=closeRoutineLateCheckout(row,"Live departure/approved expectation no longer reports this overdue condition; physical turnover remains governed by Cloudbeds departure truth.","SYSTEM · Front Desk controls",snapshot.asOf);resolved++;changed=true;lateEvents.push({row:cases[i],eventType:"LATE_CHECKOUT_RESOLVED"});audits.push(audit(`${row.category} · ${row.guest} · routine outcome recorded and closed`));}
      if(row.id.startsWith(noShowPrefix)&&!noShowIds.has(row.id)&&row.reservationID&&row.noShow){const current=arrivalByReservation.get(row.reservationID);if(current&&current.status!==row.noShow.sourceStatus){cases[i]={...row,noShow:{...row.noShow,sourceStatus:current.status,lastObservedAt:arrivalWindow.asOf}};changed=true;audits.push(audit(`${guestCaseEvidenceLabel(row)} · ${row.guest} · Cloudbeds source changed to ${current.status} · governed case remains open until consequences are explicitly resolved`));}}
    }
    if(closingStandard&&closing&&result){const id=closingTaskId(closing.date);const existing=tasks.find(task=>task.id===id);const status=result.reconciled?"VERIFIED" as const:"OPEN" as const;const source:TaskInstance={id,title:`Front Desk closing source · ${closing.date}`,role:"RECEPTION",desiredOutcome:"Front Desk card and cash closing variances are zero or an explicitly governed resolution remains open.",acceptanceCriteria:["Terminal total equals Cloudbeds card payments","Counted cash equals expected cash","Any mismatch remains visible until corrected"],evidencePolicy:"NONE",verificationPolicy:"SYSTEM",status,owner:"Front Desk",dueAt:"",source:"MANUAL",sourceRef:`frontdesk-closing-source:${closing.date}`,evidence:[`Cloudbeds card ${closing.cloudbedsCardTotal}; terminal ${closing.terminalTotal}; expected cash ${closing.expectedCash}; counted cash ${closing.countedCash}; card variance ${result.cardVariance}; cash variance ${result.cashVariance}`]};if(!existing||existing.status!==source.status||existing.evidence?.[0]!==source.evidence?.[0]){const index=tasks.findIndex(task=>task.id===id);if(index>=0)tasks[index]={...existing,...source};else tasks.push(source);closingChanged=true;changed=true;audits.push(audit(`Closing ${closing.date} · card variance ${result.cardVariance} · cash variance ${result.cashVariance} · ${result.reconciled?"reconciled":"exception open"}`));}}
    if(!changed)return state;return{...state,guestCases:cases,tasks,auditTrail:[...audits,...state.auditTrail]};
  });
  for(const event of lateEvents)await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:event.eventType,source:"FRONT_DESK",sourceRef:event.row.id,entityType:"GUEST_CASE",entityId:event.row.id,actor:"SYSTEM · Front Desk controls",correlationId:event.row.id,payload:{standardId:LATE_CHECKOUT_STANDARD_ID,reservationID:event.row.reservationID,status:event.row.status,note:event.row.followUpNote||null,sourceAsOf:snapshot.asOf}});

  const {requirements:progressed,...readiness}=await reconcileRequirementsWithReadiness();
  const verifiedGuestCases=new Set(progressed.filter(row=>row.status==="VERIFIED"&&row.guestCaseId).map(row=>row.guestCaseId as string));
  if(verifiedGuestCases.size){await saveHouse(state=>{let changed=false;const cases=state.guestCases.map(row=>{if(!caseOpen(row)||row.category==="No-show"||!row.id.startsWith("FD-AUTO-")||!verifiedGuestCases.has(row.id))return row;changed=true;resolved++;return{...row,status:"RESOLVED" as const,followUpStatus:"COMPLETED" as const,followUpNote:"Published Requirement outcome verified.",guestOutcome:"RECOVERED" as const};});return changed?{...state,guestCases:cases,auditTrail:[audit(`${verifiedGuestCases.size} Front Desk automated case outcome(s) verified and closed`),...state.auditTrail]}:state;});}

  const activeRequirements=await listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true});
  return{ok:true,...readiness,date:snapshot.date,lateCheckoutDetected:late.length,noShowDetected:noShowObservations.length,roomMovesDetected:moves.length,moveCasesCreated:moveCreated,closingSubmitted:Boolean(closing),closingReconciled:result?.reconciled??null,created,resolved,activeRequirements:activeRequirements.length};
}
