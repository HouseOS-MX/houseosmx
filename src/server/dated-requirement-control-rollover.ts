import {OPERATING_DATE_SUPERSEDED,planDatedRequirementControlRollover} from "@/domain/dated-requirement-control-rollover";
import {appendOperationalEvents,listAllRequirements,supersedeRequirements} from "@/server/binding-store";
import {getSharedDocument,readCurrentHouseDayMetadata,saveSharedDocument} from "@/server/house-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const CONTROL_SCOPE="dated-requirement-control-rollover-v1";
export type DatedControlRolloverMode="DRY_RUN"|"APPLY";

function operatingDate(value:unknown){if(!value||typeof value!=="object"||Array.isArray(value))return null;const date=(value as Record<string,unknown>).operatingDate;return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)?date:null;}

export async function rolloverDatedRequirementControls(input:{mode:DatedControlRolloverMode;operatingDate:string;actor:string;successorEvidence?:string}){
 const requirements=await listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true}),plan=planDatedRequirementControlRollover(requirements,{operatingDate:input.operatingDate,successorEvidence:input.successorEvidence});
 if(input.mode==="DRY_RUN"||!plan.safe||!plan.proposedClosures.length)return{mode:input.mode,applied:0,plan};
 const terminalizedAt=new Date().toISOString(),rows=plan.proposedClosures.map(row=>row.requirement),closed=await supersedeRequirements(rows,{terminalizedAt});
 const proposalById=new Map(plan.proposedClosures.map(row=>[row.requirement.id,row]));
 await appendOperationalEvents(closed.map(row=>{const proposal=proposalById.get(row.id)!;return{occurredAt:terminalizedAt,propertyId:row.propertyId,eventType:"REQUIREMENT_STATUS_CHANGED",source:"SYSTEM",sourceRef:row.sourceRef,entityType:row.subjectType,entityId:row.subjectId,requirementId:row.id,personId:row.assignedPersonId,actor:input.actor,correlationId:row.key,payload:{previousStatus:proposal.requirement.status,status:"SUPERSEDED",reason:OPERATING_DATE_SUPERSEDED,controlType:proposal.identity.controlType,priorOperatingDate:proposal.identity.operatingDate,currentOperatingDate:input.operatingDate,successorEvidence:proposal.successorEvidence,terminalizedAt,hardDeleted:false}}}));
 return{mode:input.mode,applied:closed.length,terminalizedRequirementIds:closed.map(row=>row.id),plan};
}

export async function reconcileDatedRequirementControlRollover(mode:DatedControlRolloverMode,actor="SYSTEM · Dated Requirement control rollover"){
 const date=operatingDate(await readCurrentHouseDayMetadata());if(!date)throw new Error("House operating date is unavailable; dated Requirements were not changed.");
 const result=await rolloverDatedRequirementControls({mode,operatingDate:date,actor});
 if(mode==="APPLY"&&result.plan.safe){for(let attempt=0;attempt<3;attempt++){const doc=await getSharedDocument(CONTROL_SCOPE),saved=await saveSharedDocument(CONTROL_SCOPE,{version:1,enabled:true,enabledAt:new Date().toISOString(),enabledBy:actor,lastOperatingDate:date},doc?.revision||0,actor);if(saved.ok)return result}throw new Error("Dated Requirement automatic rollover could not be enabled safely.")}
 return result;
}

export async function autoRolloverDatedRequirementControls(input:{operatingDate:string;actor:string;successorEvidence:string}){const control=await getSharedDocument(CONTROL_SCOPE),state=control?.state&&typeof control.state==="object"&&!Array.isArray(control.state)?control.state as Record<string,unknown>:null;if(state?.enabled!==true)return null;return rolloverDatedRequirementControls({mode:"APPLY",...input});}

