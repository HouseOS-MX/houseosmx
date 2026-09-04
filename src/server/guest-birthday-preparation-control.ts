import {randomUUID} from "node:crypto";
import type {Requirement} from "@/domain/requirement";
import {requirementKey,terminalRequirementStatuses} from "@/domain/requirement";
import {getCanonicalCloudbedsGuests} from "@/server/cloudbeds-sync";
import {appendOperationalEvent,getRequirementByKey,upsertRequirement} from "@/server/binding-store";

const PROPERTY_ID="8335835769864192";
const CONTROL_PREFIX="birthday-preparation";
const dateOnly=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;

const policy:Requirement["policy"]={
  source:"SOURCE_TRUTH",
  evidencePolicy:["FRONT_DESK_OBSERVATION","ACTIVITIES_OR_BAR_OBSERVATION"],
  verificationPolicy:"MANAGER · personalized birthday plan reviewed",
  independentVerification:false,
  deadlinePolicy:"NONE",
  escalationPolicy:[],
};

export type BirthdayPreparationCandidate={
  reservationID:string;
  guestID:string|null;
  guestName:string;
  checkIn:string|null;
  birthdayDate:string;
};

export function birthdayPreparationCandidates(date:string,guests:Awaited<ReturnType<typeof getCanonicalCloudbedsGuests>>["data"]):BirthdayPreparationCandidate[]{
  return guests.upcomingBirthdays
    .filter(guest=>guest.birthdayInDays===1&&dateOnly(guest.checkIn)===date&&Boolean(guest.birthdayDate))
    .map(guest=>({reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName,checkIn:guest.checkIn,birthdayDate:guest.birthdayDate!}));
}

function buildRequirement(date:string,candidate:BirthdayPreparationCandidate,existing?:Requirement|null):Requirement{
  const stamp=new Date().toISOString();
  const identity=candidate.guestID||candidate.reservationID;
  const sourceRef=`${CONTROL_PREFIX}:${date}:${candidate.reservationID}:${identity}`;
  const key=requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef,subjectType:"RESERVATION",subjectId:candidate.reservationID});
  const observation=`Birthday preparation · ${candidate.guestName} · arriving today · birthday tomorrow. Observe before designing the surprise: confirm actual arrival context, whether the guest connects with others, and whether their style appears social, quiet or private. Front Desk observes first; Activities and Bar continue the observation if they naturally interact. Do not promise a celebration.`;
  const requiredOutcome="By this evening record FACT: what we observed; RECOMMENDATION: what kind of birthday fits the guest; PLAN: what must be prepared tonight; OWNER: one person for each piece; READY BY: tomorrow before the agreed time. If a personalized poster is recommended, obtain a photo naturally and only with the guest's permission; never use a candid image without their knowledge.";
  if(existing&&terminalRequirementStatuses.has(existing.status))return existing;
  return{
    id:existing?.id||randomUUID(),
    key:existing?.key||key,
    propertyId:PROPERTY_ID,
    source:"GUEST",
    sourceRef,
    subjectType:"RESERVATION",
    subjectId:candidate.reservationID,
    observation,
    requiredOutcome:existing?.requiredOutcome||requiredOutcome,
    priority:"NORMAL",
    status:existing?.status||"OPEN",
    ownerFunction:"Front Desk",
    assignedPersonId:existing?.assignedPersonId,
    policy:existing?.policy||policy,
    evidenceIds:existing?.evidenceIds||[],
    verification:existing?.verification,
    createdAt:existing?.createdAt||stamp,
    updatedAt:stamp,
    satisfiedAt:existing?.satisfiedAt,
  };
}

export async function refreshBirthdayPreparationControls(force=false){
  const canonical=await getCanonicalCloudbedsGuests(force);
  const date=canonical.data.date;
  const candidates=birthdayPreparationCandidates(date,canonical.data);
  const requirements:Requirement[]=[];
  for(const candidate of candidates){
    const identity=candidate.guestID||candidate.reservationID;
    const sourceRef=`${CONTROL_PREFIX}:${date}:${candidate.reservationID}:${identity}`;
    const key=requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef,subjectType:"RESERVATION",subjectId:candidate.reservationID});
    const existing=await getRequirementByKey(key);
    const next=buildRequirement(date,candidate,existing);
    const changed=!existing||existing.observation!==next.observation||existing.requiredOutcome!==next.requiredOutcome||existing.status!==next.status||existing.assignedPersonId!==next.assignedPersonId;
    const saved=changed?await upsertRequirement(next):existing!;
    requirements.push(saved);
    if(changed&&!existing){
      await appendOperationalEvent({
        propertyId:PROPERTY_ID,
        eventType:"GUEST_BIRTHDAY_PREPARATION_CREATED",
        source:"CLOUDBEDS",
        sourceRef,
        entityType:"RESERVATION",
        entityId:candidate.reservationID,
        requirementId:saved.id,
        personId:saved.assignedPersonId,
        actor:"SYSTEM · Guest birthday anticipation",
        correlationId:saved.key,
        payload:{guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,checkIn:candidate.checkIn,preparationDate:date},
      });
    }
  }
  return{ok:true as const,date,candidates,requirements};
}
