import type {Requirement} from "@/domain/requirement";
import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import type {GuestCase} from "@/domain/types";

export const CONTINUATION_CONFIRMED="CONTINUATION_CONFIRMED" as const;
export const REVIEWED_CONTINUATION_MAX=2;

export type ContinuationEvidence={
 freshness:"LIVE"|"STALE"|"UNAVAILABLE";
 authoritative:boolean;
 complete:boolean;
 serviceDate:string;
 operatingDate:string;
 refreshedAt:string;
};

export type ContinuationProposal={
 requirement:Requirement;
 guestCase:GuestCase;
 reservationID:string;
 currentStay:ContinuationStay;
 reason:typeof CONTINUATION_CONFIRMED;
};

export type ContinuationStay={reservationID:string;guestName:string;status:string;checkIn:string|null;checkOut:string|null};

export type ContinuationBlock={requirement:Requirement;reason:string};

const normalizedStatus=(value:string)=>value.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_");
const currentCheckedIn=(stay:ContinuationStay)=>["checked_in","in_house","inhouse"].includes(normalizedStatus(stay.status));
const sourceIdentity=(sourceRef:string)=>{
 const match=/^FD-AUTO-LATE-(\d{4}-\d{2}-\d{2})-([^:]+):(.+)$/.exec(sourceRef);
 return match?{detectedDate:match[1],reservationID:match[2],unitIdentity:match[3]}:null;
};

function consequenceReason(requirement:Requirement,guestCase:GuestCase,control?:RequirementLifecycleControl|null){
 if(requirement.status!=="WAITING_VERIFICATION")return`Requirement status ${requirement.status} is not continuation residue.`;
 if(requirement.assignedPersonId)return"An operator assignment remains attached.";
 if(requirement.evidenceIds.length)return"Requirement evidence remains attached.";
 if((requirement.relatedRequirementIds||[]).length)return"Related Requirement history remains attached.";
 if(requirement.eventId||requirement.maintenanceId)return"A downstream operational record remains attached.";
 if(control&&(control.firstAcknowledgedAt||control.firstActionAt||control.statusOverride||control.block||control.deferral||control.dispute||control.deadlineOverride||control.transfer||control.dependencyIds.length||control.attribution||control.cancellation||control.reopenedAt))return"Independent lifecycle activity remains attached.";
 if(guestCase.status!=="RESOLVED")return"The late-checkout guest case is not source-resolved.";
 if(guestCase.containment||guestCase.blockedUnitIds?.length)return"Physical containment or blocked units remain attached.";
 if(guestCase.followUpStatus==="DUE"||guestCase.guestOutcome==="NOT_RECOVERED")return"Guest follow-up or recovery remains unresolved.";
 if(guestCase.operationalOutcome&&guestCase.operationalOutcome!=="UNCONFIRMED")return"An independent operational outcome remains recorded.";
 if(guestCase.noShow||guestCase.conduct)return"A separate guest consequence record remains attached.";
 return null;
}

export function planGuestContinuationTerminalization(input:{requirements:Requirement[];guestCases:GuestCase[];lifecycleControls:Record<string,RequirementLifecycleControl>;currentInHouse:ContinuationStay[];evidence:ContinuationEvidence}){
 const sourceSafe=input.evidence.freshness==="LIVE"&&input.evidence.authoritative&&input.evidence.complete&&input.evidence.serviceDate===input.evidence.operatingDate;
 const sourceReason=input.evidence.freshness!=="LIVE"?"Cloudbeds current-stay truth is not LIVE.":!input.evidence.authoritative?"Cloudbeds current-stay truth is not authoritative.":!input.evidence.complete?"Cloudbeds current-stay truth is incomplete.":input.evidence.serviceDate!==input.evidence.operatingDate?"Cloudbeds service date does not match the House operating date.":"Complete authoritative current-stay truth is LIVE.";
 const currentByReservation=new Map(input.currentInHouse.filter(currentCheckedIn).map(stay=>[stay.reservationID,stay]));
 const cases=new Map(input.guestCases.map(row=>[row.id,row]));
 const late=input.requirements.filter(row=>row.source==="GUEST"&&row.subjectType==="GUEST_CASE"&&row.sourceRef.startsWith("FD-AUTO-LATE-"));
 const proposedClosures:ContinuationProposal[]=[],blocked:ContinuationBlock[]=[];
 for(const requirement of late){
  const identity=sourceIdentity(requirement.sourceRef),guestCase=cases.get(requirement.guestCaseId||requirement.subjectId);
  if(!identity){blocked.push({requirement,reason:"Canonical late-checkout source identity is malformed."});continue;}
  if(!guestCase||requirement.guestCaseId!==guestCase.id||requirement.subjectId!==guestCase.id){blocked.push({requirement,reason:"Canonical Guest Case linkage is missing or inconsistent."});continue;}
  if(guestCase.category!=="Late checkout"){blocked.push({requirement,reason:"Linked Guest Case is not a late-checkout case."});continue;}
  if(!guestCase.reservationID||guestCase.reservationID!==identity.reservationID){blocked.push({requirement,reason:"Exact reservation identity does not match the canonical source reference."});continue;}
  const stay=currentByReservation.get(identity.reservationID);
  if(!stay){blocked.push({requirement,reason:"The exact reservation is not currently checked in."});continue;}
  const consequence=consequenceReason(requirement,guestCase,input.lifecycleControls[requirement.id]);
  if(consequence){blocked.push({requirement,reason:consequence});continue;}
  proposedClosures.push({requirement,guestCase,reservationID:identity.reservationID,currentStay:stay,reason:CONTINUATION_CONFIRMED});
 }
 const withinReviewedBound=proposedClosures.length<=REVIEWED_CONTINUATION_MAX;
 return{
  safe:sourceSafe&&withinReviewedBound,
  reason:!sourceSafe?sourceReason:!withinReviewedBound?`Fresh source truth produced ${proposedClosures.length} candidates, exceeding the reviewed maximum of ${REVIEWED_CONTINUATION_MAX}.`:sourceReason,
  proposedClosures:sourceSafe&&withinReviewedBound?proposedClosures:[],
  reviewedCandidates:proposedClosures,
  blocked,
  activeLateCheckout:late.length,
  excludedActive:input.requirements.filter(row=>!late.includes(row)),
  evidence:input.evidence,
 };
}
