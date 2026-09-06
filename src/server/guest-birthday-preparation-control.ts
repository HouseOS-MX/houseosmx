import {randomUUID} from "node:crypto";
import type {Requirement} from "@/domain/requirement";
import {requirementKey,terminalRequirementStatuses} from "@/domain/requirement";
import {getCanonicalCloudbedsGuests} from "@/server/cloudbeds-sync";
import {getBirthdayPartyContexts,type BirthdayPartyContext} from "@/server/cloudbeds-travel-party";
import {appendOperationalEvent,getRequirementByKey,upsertRequirement} from "@/server/binding-store";

const PROPERTY_ID="8335835769864192";
const CONTROL_PREFIX="birthday-preparation";
const dateOnly=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
const dayBefore=(value:string)=>{const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()-1);return date.toISOString().slice(0,10);};
export const birthdayPreparationSourceRef=(birthdayDate:string,reservationID:string,guestID:string|null)=>`${CONTROL_PREFIX}:${birthdayDate}:${reservationID}:${guestID||reservationID}`;

/** Decision 8: context is due 18:00 the day before only when source truth proves
 * the guest was already available before that day. Date-only arrival data cannot
 * prove whether a same-day arrival occurred before or after 18:00, so House OS
 * exposes no deadline rather than creating a false staff failure. */
export function birthdayContextDueAt(birthdayDate:string,checkIn:string|null){const arrival=dateOnly(checkIn),cutoffDay=dayBefore(birthdayDate);if(!arrival||arrival>=cutoffDay)return null;return`${cutoffDay}T18:00:00-06:00`;}

const policy=(deadline:boolean):Requirement["policy"]=>({source:"SOURCE_TRUTH",evidencePolicy:["CLOUDBEDS_RESERVATION_CONTEXT","FRONT_DESK_OBSERVATION","ACTIVITIES_OR_BAR_OBSERVATION","GROUP_INPUT_WHEN_RELEVANT","PHOTO_PERMISSION_WHEN_RELEVANT"],verificationPolicy:"HOUSE_OS · valid Guest Moment disposition",independentVerification:false,deadlinePolicy:deadline?"SOURCE":"NONE",escalationPolicy:[]});

export type BirthdayPreparationCandidate={reservationID:string;guestID:string|null;guestName:string;checkIn:string|null;checkOut:string|null;status:string;birthdayDate:string;birthdayInDays:number;cloudbedsPartySize:number|null;cloudbedsContext:BirthdayPartyContext["travelParty"];};

export function birthdayPreparationCandidates(date:string,guests:Awaited<ReturnType<typeof getCanonicalCloudbedsGuests>>["data"],contexts:Record<string,BirthdayPartyContext>={}):BirthdayPreparationCandidate[]{
 return guests.upcomingBirthdays.filter(guest=>guest.birthdayInDays!==null&&guest.birthdayInDays>=0&&guest.birthdayInDays<=3&&Boolean(guest.birthdayDate)).map(guest=>{const context=contexts[`${guest.reservationID}:${guest.guestID||guest.guestName}`];return{reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName,checkIn:guest.checkIn,checkOut:guest.checkOut,status:guest.status,birthdayDate:guest.birthdayDate!,birthdayInDays:guest.birthdayInDays!,cloudbedsPartySize:context?.partySize??null,cloudbedsContext:context?.travelParty??"UNKNOWN"};});
}

function buildRequirement(_date:string,candidate:BirthdayPreparationCandidate,existing?:Requirement|null):Requirement{
 const stamp=new Date().toISOString(),sourceRef=birthdayPreparationSourceRef(candidate.birthdayDate,candidate.reservationID,candidate.guestID),key=requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef,subjectType:"RESERVATION",subjectId:candidate.reservationID});const deadline=birthdayContextDueAt(candidate.birthdayDate,candidate.checkIn);
 const sourceContext=candidate.cloudbedsContext==="SOLO"?"According to Cloudbeds this is a solo reservation. That describes the booking, not the guest's actual social context. Verify naturally.":candidate.cloudbedsContext==="PAIR"?"According to Cloudbeds this reservation has two guests. Treat that as source context and verify naturally.":candidate.cloudbedsContext==="GROUP"?`According to Cloudbeds this is a group reservation${candidate.cloudbedsPartySize?` for ${candidate.cloudbedsPartySize}`:""}. Treat that as source context and verify naturally.`:"Cloudbeds does not currently provide a reliable party-size answer. Learn the real context naturally when the guest is available.";
 const timing=candidate.birthdayInDays===0?"birthday today":candidate.birthdayInDays===1?"birthday tomorrow":`birthday in ${candidate.birthdayInDays} days`;
 const deadlineCopy=deadline?` Context is due by 18:00 Mexico City on ${dayBefore(candidate.birthdayDate)}.`:" No response deadline is asserted because date-only arrival truth cannot prove the guest was available before the day-before 18:00 cutoff; do not mark staff late for that ambiguity.";
 const observation=`Birthday preparation · ${candidate.guestName} · ${timing}. ${sourceContext} Front Desk observes first; Bar and Activities add only naturally learned context. Do not interrogate the guest and do not promise a celebration.${deadlineCopy}`;
 const requiredOutcome="The Guest Moment has enough factual context for a fitting recommendation and plan, or a valid PREFERS NO ATTENTION disposition. PMS facts remain separate from human observations. If a personalized photo or detail is used, the guest must know and consent; never pull imagery from social media or retain restricted personal data.";
 if(existing&&terminalRequirementStatuses.has(existing.status))return existing;
 return{id:existing?.id||randomUUID(),key:existing?.key||key,propertyId:PROPERTY_ID,source:"GUEST",sourceRef,subjectType:"RESERVATION",subjectId:candidate.reservationID,observation,requiredOutcome:existing?.requiredOutcome||requiredOutcome,priority:candidate.birthdayInDays<=1?"HIGH":"NORMAL",status:existing?.status||"OPEN",ownerFunction:"Front Desk",assignedPersonId:existing?.assignedPersonId,deadline:existing?.deadline||deadline||undefined,policy:existing?.policy||policy(Boolean(deadline)),evidenceIds:existing?.evidenceIds||[],verification:existing?.verification,createdAt:existing?.createdAt||stamp,updatedAt:stamp,satisfiedAt:existing?.satisfiedAt};
}

export async function refreshBirthdayPreparationControls(force=false){
 const canonical=await getCanonicalCloudbedsGuests(force),date=canonical.data.date;const birthdayGuests=canonical.data.upcomingBirthdays.filter(guest=>guest.birthdayInDays!==null&&guest.birthdayInDays>=0&&guest.birthdayInDays<=3&&Boolean(guest.birthdayDate));const contexts=await getBirthdayPartyContexts(birthdayGuests.map(guest=>({reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName}))).catch(()=>({}));const candidates=birthdayPreparationCandidates(date,canonical.data,contexts),requirements:Requirement[]=[];
 for(const candidate of candidates){const sourceRef=birthdayPreparationSourceRef(candidate.birthdayDate,candidate.reservationID,candidate.guestID),key=requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef,subjectType:"RESERVATION",subjectId:candidate.reservationID}),existing=await getRequirementByKey(key),next=buildRequirement(date,candidate,existing),changed=!existing||existing.observation!==next.observation||existing.requiredOutcome!==next.requiredOutcome||existing.status!==next.status||existing.assignedPersonId!==next.assignedPersonId||existing.deadline!==next.deadline;const saved=changed?await upsertRequirement(next):existing!;requirements.push(saved);if(changed&&!existing)await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_BIRTHDAY_PREPARATION_CREATED",source:"CLOUDBEDS",sourceRef,entityType:"RESERVATION",entityId:candidate.reservationID,requirementId:saved.id,personId:saved.assignedPersonId,actor:"SYSTEM · Guest birthday anticipation",correlationId:saved.key,payload:{guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,checkIn:candidate.checkIn,checkOut:candidate.checkOut,status:candidate.status,birthdayInDays:candidate.birthdayInDays,contextDueAt:saved.deadline||null,cloudbedsPartySize:candidate.cloudbedsPartySize,cloudbedsContext:candidate.cloudbedsContext}});}
 return{ok:true as const,date,candidates,requirements,source:canonical.data.source};
}
