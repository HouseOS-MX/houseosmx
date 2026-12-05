import {retiredDeskRecord} from '@/domain/automatic-desk-alerts';
import {cloudbedsRequirementSourceRef,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {planCloudbedsRequirementLifecycle} from "@/domain/cloudbeds-requirement-lifecycle";
import {appendOperationalEvents,listAllRequirements,terminalizeRequirements} from "@/server/binding-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export type CloudbedsLifecycleMode="DRY_RUN"|"APPLY";
const CONTROL_SCOPE="cloudbeds-requirement-lifecycle-v1";

export function currentOperationalCloudbedsSourceRefs(queue:CloudbedsWorkQueue){
 const turnoverSubjects=new Set(queue.turnover.filter(item=>item.kind==="TURNOVER").map(item=>item.houseRoomId||item.reservationID));
 const turnover=queue.turnover.filter(item=>!(item.kind==="TURNOVER"&&item.ownerFunction==="Cleaning"&&item.workReleased===false));
 return new Set([...turnover,...queue.arrivalReadiness.filter(item=>!(item.kind==="ARRIVAL_READY"&&turnoverSubjects.has(item.houseRoomId||item.reservationID)))].map(cloudbedsRequirementSourceRef));
}

function operatingDate(value:unknown){if(!value||typeof value!=="object"||Array.isArray(value))return null;const date=(value as Record<string,unknown>).operatingDate;return typeof date==="string"?date:null;}

async function reconcileFromQueue(mode:CloudbedsLifecycleMode,queue:CloudbedsWorkQueue,houseDate:string,actor:string){
 const requirements=await listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true});
 const plan=planCloudbedsRequirementLifecycle(requirements.filter(row=>!retiredDeskRecord(row)),{source:"CLOUDBEDS_PMS",freshness:queue.sourceFreshness==="LIVE"?"LIVE":queue.sourceFreshness==="STALE"?"STALE":"UNAVAILABLE",authoritative:queue.sourceFreshness==="LIVE",complete:queue.housekeepingAvailable===true,serviceDate:queue.date,operatingDate:houseDate,refreshedAt:queue.asOf,currentSourceRefs:currentOperationalCloudbedsSourceRefs(queue)});
 if(mode==="DRY_RUN"||!plan.safe||!plan.proposedClosures.length)return{mode,applied:0,plan};
 const closedAt=new Date().toISOString(),reason=`SOURCE_CONDITION_RESOLVED · absent from complete authoritative Cloudbeds operational candidates refreshed ${queue.asOf}`;
 const closed=await terminalizeRequirements(plan.proposedClosures,{closedAt,verifiedBy:actor,reason});
 await appendOperationalEvents(closed.map(row=>({occurredAt:closedAt,propertyId:row.propertyId,eventType:"REQUIREMENT_STATUS_CHANGED",source:"CLOUDBEDS",sourceRef:row.sourceRef,entityType:row.subjectType,entityId:row.subjectId,requirementId:row.id,personId:row.assignedPersonId,actor,correlationId:row.key,payload:{previousStatus:plan.proposedClosures.find(candidate=>candidate.id===row.id)?.status||null,status:"VERIFIED",reason:"SOURCE_CONDITION_RESOLVED",authoritativeSource:"CLOUDBEDS_PMS",sourceRefreshTimestamp:queue.asOf,sourceRef:row.sourceRef,hardDeleted:false}})));
 return{mode,applied:closed.length,closedRequirementIds:closed.map(row=>row.id),plan};
}

async function enableAutomaticReconciliation(actor:string,sourceRefreshTimestamp:string){for(let attempt=0;attempt<3;attempt++){const doc=await getSharedDocument(CONTROL_SCOPE),saved=await saveSharedDocument(CONTROL_SCOPE,{version:1,enabled:true,enabledAt:new Date().toISOString(),enabledBy:actor,lastAcceptedSourceRefresh:sourceRefreshTimestamp},doc?.revision||0,actor);if(saved.ok)return}throw new Error("Cloudbeds Requirement automatic reconciliation could not be enabled safely.")}

export async function reconcileCloudbedsRequirementLifecycle(mode:CloudbedsLifecycleMode,actor="SYSTEM · Cloudbeds requirement lifecycle"){
 const [queue,house]=await Promise.all([getCloudbedsOperationsQueue(true),getSharedDocument("house")]);const houseDate=operatingDate(house?.state);
 if(!houseDate)throw new Error("House operating date is unavailable; Cloudbeds Requirements were not changed.");
 const result=await reconcileFromQueue(mode,queue,houseDate,actor);if(mode==="APPLY"&&result.plan.safe)await enableAutomaticReconciliation(actor,queue.asOf);return result;
}

export async function autoReconcileCloudbedsRequirementLifecycle(queue:CloudbedsWorkQueue,houseDate:string|null){
 if(!houseDate)return null;const control=await getSharedDocument(CONTROL_SCOPE),state=control?.state&&typeof control.state==="object"&&!Array.isArray(control.state)?control.state as Record<string,unknown>:null;if(state?.enabled!==true)return null;return reconcileFromQueue("APPLY",queue,houseDate,"SYSTEM · Cloudbeds requirement lifecycle");
}
