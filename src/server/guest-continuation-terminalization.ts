import {CONTINUATION_CONFIRMED,planGuestContinuationTerminalization} from "@/domain/guest-continuation-terminalization";
import type {RuntimeState} from "@/domain/types";
import {appendOperationalEvents,listAllRequirements,terminalizeRequirements} from "@/server/binding-store";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getSharedDocument} from "@/server/house-store";
import {listRequirementLifecycleControls} from "@/server/requirement-lifecycle-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export type GuestContinuationMode="DRY_RUN"|"APPLY";

function houseState(value:unknown){return value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<RuntimeState>:null;}

export async function reconcileGuestContinuationTerminalization(mode:GuestContinuationMode,actor="SYSTEM · Guest continuation terminalization"){
 const [requirements,houseDoc,today,lifecycleControls]=await Promise.all([
  listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true}),
  getSharedDocument("house"),
  getCanonicalCloudbedsToday(true),
  listRequirementLifecycleControls(),
 ]);
 const house=houseState(houseDoc?.state),operatingDate=house?.operatingDate;
 if(!operatingDate)throw new Error("House operating date is unavailable; Guest Requirements were not changed.");
 const plan=planGuestContinuationTerminalization({
  requirements,
  guestCases:house?.guestCases||[],
  lifecycleControls,
  currentInHouse:today.data.inHouse,
  evidence:{freshness:today.sync.freshness,authoritative:today.sync.freshness==="LIVE"&&today.data.source==="cloudbeds",complete:today.sync.freshness==="LIVE"&&today.data.ok===true&&Array.isArray(today.data.inHouse),serviceDate:today.data.date,operatingDate,refreshedAt:today.sync.syncedAt},
 });
 if(mode==="DRY_RUN"||!plan.safe||!plan.proposedClosures.length)return{mode,applied:0,plan};
 const terminalizedAt=new Date().toISOString(),reason=`${CONTINUATION_CONFIRMED} · exact reservation remains checked in in complete authoritative Cloudbeds truth refreshed ${plan.evidence.refreshedAt}; prior late-departure condition did not become turnover truth.`;
 const rows=plan.proposedClosures.map(row=>row.requirement),closed=await terminalizeRequirements(rows,{closedAt:terminalizedAt,verifiedBy:actor,reason}),proposalById=new Map(plan.proposedClosures.map(row=>[row.requirement.id,row]));
 await appendOperationalEvents(closed.map(row=>{const proposal=proposalById.get(row.id)!;return{occurredAt:terminalizedAt,propertyId:row.propertyId,eventType:"REQUIREMENT_STATUS_CHANGED",source:"CLOUDBEDS",sourceRef:row.sourceRef,entityType:row.subjectType,entityId:row.subjectId,requirementId:row.id,personId:row.assignedPersonId,actor,correlationId:row.key,payload:{previousStatus:proposal.requirement.status,status:"VERIFIED",reason:CONTINUATION_CONFIRMED,reservationID:proposal.reservationID,authoritativeSource:"CLOUDBEDS_PMS",sourceRefreshTimestamp:plan.evidence.refreshedAt,terminalizedAt,hardDeleted:false,paymentVerified:false,guestRecoveryVerified:false,inventoryVerified:false,housekeepingVerified:false}}}));
 return{mode,applied:closed.length,terminalizedRequirementIds:closed.map(row=>row.id),plan};
}
