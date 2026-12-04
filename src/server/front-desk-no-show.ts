import {applyNoShowResolution,noShowResolutionSummary,type NoShowResolutionInput} from "@/domain/front-desk-no-show";
import type {GuestCase,RuntimeState} from "@/domain/types";
import {randomUUID} from "node:crypto";
import {appendOperationalEventOnce} from "@/server/binding-store";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {reconcileRequirements} from "@/server/requirement-engine";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const localClock=()=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());
const audit=(actor:string,record:string,at:string)=>({id:`AU-NS-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,time:localClock(),type:"FRONT_DESK_NOSHOW",actor,record,occurredAt:at,source:"HOUSE_OS"});
const stateFrom=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as RuntimeState:null;

async function mutateHouse(actor:string,updater:(state:RuntimeState)=>{state:RuntimeState;caseRecord:GuestCase}){
 for(let attempt=0;attempt<5;attempt++){
  const doc=await getSharedDocument("house"),current=stateFrom(doc?.state);if(!current)throw new Error("House operating state is unavailable.");
  const result=updater(current);if(result.state===current)return result.caseRecord;
  const saved=await saveSharedDocument("house",result.state,doc?.revision||0,actor);if(saved.ok)return result.caseRecord;
 }
 throw new Error("No-show state changed on another device. Refresh and try again.");
}

export async function submitNoShowResolution(caseId:string,input:NoShowResolutionInput,actor:string,expectedAt?:string){
 if(!caseId.trim())throw new Error("No-show case ID is required.");if(!actor.trim())throw new Error("No-show actor identity is required.");
 const at=new Date().toISOString();
 const saved=await mutateHouse(actor,current=>{
  const existing=current.guestCases.find(row=>row.id===caseId);if(!existing)throw new Error("No-show case not found.");
  if(existing.category!=="No-show")throw new Error("This control can resolve only No-show cases.");
  if(!existing.reservationID)throw new Error("No-show case is missing its Cloudbeds reservation ID.");
  if(!existing.noShow)throw new Error("Canonical no-show source metadata is missing. Run Front Desk automation before resolving this case.");
  const original=existing.noShow;
  const control=applyNoShowResolution(original,input,actor,at);
  if(original.resolutionSubmittedAt && original.resolutionSubmittedBy===actor && (["contactOutcome","contactNote","paymentOutcome","paymentNote","inventoryOutcome","inventoryNote","reservationOutcome","resolutionNote"] as const).every(key=>original[key]===control[key]))return {state:current,caseRecord:existing};
  if(expectedAt!==undefined && (original.resolutionSubmittedAt||"")!==expectedAt)throw Error("This resolution changed. Reopen the case and review the saved outcome.");
  const summary=noShowResolutionSummary(control);
  const next:GuestCase={...existing,noShow:{...control,resolutionAuditId:randomUUID()},status:"RESOLVED",followUpStatus:"COMPLETED",followUpNote:summary,guestOutcome:"UNKNOWN",operationalOutcome:"NOT_REQUIRED"};
  return{caseRecord:next,state:{...current,guestCases:current.guestCases.map(row=>row.id===caseId?next:row),auditTrail:[audit(actor,`${existing.guest} · reservation ${existing.reservationID} · ${summary}`,at),...current.auditTrail].slice(0,250)}};
 });
 const eventId=saved.noShow?.resolutionAuditId;
 if(eventId)await appendOperationalEventOnce({id:eventId,propertyId:PROPERTY_ID,eventType:"FRONT_DESK_NOSHOW_RESOLUTION_SUBMITTED",source:"HOUSE_OS",sourceRef:saved.id,entityType:"GUEST_CASE",entityId:saved.id,actor,correlationId:saved.id,payload:{operationId:eventId,reservationID:saved.reservationID,guest:saved.guest,status:saved.status,path:saved.noShow?.path,detectionKind:saved.noShow?.detectionKind,sourceStatus:saved.noShow?.sourceStatus,contactOutcome:saved.noShow?.contactOutcome,paymentOutcome:saved.noShow?.paymentOutcome,inventoryOutcome:saved.noShow?.inventoryOutcome,reservationOutcome:saved.noShow?.reservationOutcome,resolutionNote:saved.noShow?.resolutionNote,resolutionSubmittedAt:saved.noShow?.resolutionSubmittedAt}},"replayed-operation");
 const requirements=await reconcileRequirements();
 return{caseRecord:saved,requirements:requirements.filter(row=>row.guestCaseId===saved.id)};
}
