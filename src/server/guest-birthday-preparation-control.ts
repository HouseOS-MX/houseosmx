import {randomUUID} from "node:crypto";
import type {Requirement} from "@/domain/requirement";
import {requirementKey,terminalRequirementStatuses} from "@/domain/requirement";
import {getCanonicalCloudbedsGuests} from "@/server/cloudbeds-sync";
import {getBirthdayPartyContexts,type BirthdayPartyContext} from "@/server/cloudbeds-travel-party";
import {appendOperationalEvent,getRequirementByKey,upsertRequirement} from "@/server/binding-store";

const PROPERTY_ID="8335835769864192";
const CONTROL_PREFIX="birthday-preparation";
const dateOnly=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;

const policy:Requirement["policy"]={
  source:"SOURCE_TRUTH",
  evidencePolicy:["CLOUDBEDS_RESERVATION_CONTEXT","FRONT_DESK_OBSERVATION","ACTIVITIES_OR_BAR_OBSERVATION","GROUP_INPUT_WHEN_RELEVANT","PHOTO_PERMISSION_WHEN_RELEVANT"],
  verificationPolicy:"MANAGER · personalized birthday recommendation and preparation plan reviewed",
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
  cloudbedsPartySize:number|null;
  cloudbedsContext:BirthdayPartyContext["travelParty"];
};

export function birthdayPreparationCandidates(
  date:string,
  guests:Awaited<ReturnType<typeof getCanonicalCloudbedsGuests>>["data"],
  contexts:Record<string,BirthdayPartyContext>={},
):BirthdayPreparationCandidate[]{
  return guests.upcomingBirthdays
    .filter(guest=>guest.birthdayInDays===1&&dateOnly(guest.checkIn)===date&&Boolean(guest.birthdayDate))
    .map(guest=>{
      const context=contexts[`${guest.reservationID}:${guest.guestID||guest.guestName}`];
      return{
        reservationID:guest.reservationID,
        guestID:guest.guestID,
        guestName:guest.guestName,
        checkIn:guest.checkIn,
        birthdayDate:guest.birthdayDate!,
        cloudbedsPartySize:context?.partySize??null,
        cloudbedsContext:context?.travelParty??"UNKNOWN",
      };
    });
}

function buildRequirement(date:string,candidate:BirthdayPreparationCandidate,existing?:Requirement|null):Requirement{
  const stamp=new Date().toISOString();
  const identity=candidate.guestID||candidate.reservationID;
  const sourceRef=`${CONTROL_PREFIX}:${date}:${candidate.reservationID}:${identity}`;
  const key=requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef,subjectType:"RESERVATION",subjectId:candidate.reservationID});
  const sourceContext=candidate.cloudbedsContext==="SOLO"
    ?"According to Cloudbeds this is a solo reservation. That tells us how the guest booked; it does not necessarily tell us how they are traveling or what kind of experience they would enjoy. Verify the real context on arrival."
    :candidate.cloudbedsContext==="PAIR"
      ?"According to Cloudbeds this reservation has two guests. Treat that as useful source context and verify the real social context on arrival."
      :candidate.cloudbedsContext==="GROUP"
        ?`According to Cloudbeds this is a group reservation${candidate.cloudbedsPartySize?` for ${candidate.cloudbedsPartySize}`:""}. Treat that as useful source context and verify the real social context on arrival.`
        :"Cloudbeds does not currently give us a reliable party-size answer for this reservation. Learn the real context on arrival.";
  const groupInstruction=" If the guest is with a group, discreetly identify one appropriate person who knows them and speak with that person without the birthday guest present. Learn what the guest would actually enjoy or dislike. Do not recruit the whole group before understanding the person. Group input is evidence, not unquestioned fact.";
  const observation=`Birthday preparation · ${candidate.guestName} · arriving today · birthday tomorrow. ${sourceContext} Front Desk observes first: are they actually alone, meeting friends here, already connected with guests, quiet/private, open, or immediately social? Activities and Bar continue the same observation if they naturally interact later.${groupInstruction} Do not promise a celebration.`;
  const requiredOutcome="By this evening record FACT: what we observed and what Cloudbeds said; RECOMMENDATION: what kind of birthday fits the guest; PLAN: what must be prepared tonight; OWNER: one named person for each piece; READY BY: tomorrow before the agreed time. If a personalized poster may fit, collect the inputs today: preferred/correct name, language, useful personal detail or tone, who should sign it, placement, print size/printer availability, designer/print owner, ready-by time, and a natural photo only with the guest's knowledge and permission. A group photo is acceptable when it is more natural and everyone pictured knows the photo is being taken. Never use a candid image or pull a photo from social media without permission.";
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
  const birthdayGuests=canonical.data.upcomingBirthdays.filter(guest=>guest.birthdayInDays===1&&dateOnly(guest.checkIn)===date&&Boolean(guest.birthdayDate));
  const contexts=await getBirthdayPartyContexts(birthdayGuests.map(guest=>({reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName}))).catch(()=>({}));
  const candidates=birthdayPreparationCandidates(date,canonical.data,contexts);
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
        payload:{guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,checkIn:candidate.checkIn,preparationDate:date,cloudbedsPartySize:candidate.cloudbedsPartySize,cloudbedsContext:candidate.cloudbedsContext},
      });
    }
  }
  return{ok:true as const,date,candidates,requirements};
}
