import {randomUUID} from "node:crypto";
import type {Requirement} from "@/domain/requirement";
import {requirementKey} from "@/domain/requirement";
import type {CloudbedsGuestIntelligence,GuestNationalitySummary,GuestTruthCounts} from "@/server/cloudbeds-guest-intelligence";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {appendOperationalEvent,getRequirementByKey,upsertRequirement} from "@/server/binding-store";
import {autoRolloverDatedRequirementControls} from "@/server/dated-requirement-control-rollover";

const PROPERTY_ID="8335835769864192";
const CONTROL_PREFIX="guest-data-completeness";

export type GuestDataCoverage={
  expectedGuests:number;
  profileRecords:number;
  profileMissing:number;
  populationComplete:boolean;
  countryKnown:number;
  countryUnknown:number;
  nationalityKnown?:number;
  nationalityUnknown?:number;
  nationalityConflict?:number;
  nationalityIncomplete?:number;
  residenceCountryKnown?:number;
  residenceCountryUnknown?:number;
  dobKnown:number;
  dobUnknown:number|null;
  dobCoverageStatus:"AVAILABLE"|"UNAVAILABLE";
  birthdayAlertsComplete:boolean|null;
};

export type GuestDataCompletenessControl={
  active:boolean;
  status:"OPEN"|"VERIFIED";
  requirementId:string|null;
  targetMissing:number;
  coverage:GuestDataCoverage;
};

const dateOnly=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;

const currentInHouse=(guest:CloudbedsGuestIntelligence["guests"][number],serviceDate?:string)=>{
  const status=guest.status.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_");
  if(!["checked_in","in_house","inhouse"].includes(status))return false;
  if(!serviceDate)return true;
  const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);
  if(checkIn&&checkIn>serviceDate)return false;
  // Cloudbeds checkout dates are exclusive for the occupied-stay population.
  // This also prevents an extension's prior reservation segment from being
  // counted alongside the segment that begins on the handoff date.
  if(checkOut&&checkOut<=serviceDate)return false;
  return true;
};

function reconcileRelevantGuestProfiles(guests:CloudbedsGuestIntelligence["guests"],serviceDate?:string){
  const profiles=new Map<string,CloudbedsGuestIntelligence["guests"][number]>();
  for(const [index,guest] of guests.entries()){
    if(!currentInHouse(guest,serviceDate))continue;
    const normalizedName=guest.guestName.trim().toLowerCase().replace(/\s+/g," ");
    const key=guest.guestID?`g:${guest.guestID}`:`r:${guest.reservationID}:${normalizedName||index}`;
    const prior=profiles.get(key);
    // Duplicate source rows represent one guest. Preserve the strongest DOB
    // evidence instead of allowing a blank duplicate to erase it.
    profiles.set(key,prior?{...prior,...guest,birthDate:guest.birthDate||prior.birthDate}:guest);
  }
  return[...profiles.values()];
}

export function calculateGuestDataCoverage(input:{guests:CloudbedsGuestIntelligence["guests"];nationalities:GuestNationalitySummary;nationalityTruth?:GuestTruthCounts;residenceCountries?:GuestNationalitySummary;expectedGuests:number;dobSourceAvailable?:boolean;serviceDate?:string}):GuestDataCoverage{
  const expectedGuests=Math.max(0,Math.round(Number.isFinite(input.expectedGuests)?input.expectedGuests:0));
  const currentProfiles=reconcileRelevantGuestProfiles(input.guests,input.serviceDate);
  const profileRecords=Math.min(expectedGuests,currentProfiles.length);
  const populationComplete=currentProfiles.length===expectedGuests;
  const nationalityKnown=Math.min(expectedGuests,Math.max(0,input.nationalityTruth?.KNOWN??input.nationalities.representedGuests));
  const nationalityConflict=Math.min(expectedGuests,Math.max(0,input.nationalityTruth?.CONFLICT??0));
  const nationalityIncomplete=Math.min(expectedGuests,Math.max(0,input.nationalityTruth?.INCOMPLETE??0));
  const nationalityUnknown=Math.max(0,expectedGuests-nationalityKnown-nationalityConflict-nationalityIncomplete);
  const residenceCountryKnown=Math.min(expectedGuests,Math.max(0,input.residenceCountries?.representedGuests??input.nationalities.representedGuests));
  const residenceCountryUnknown=Math.max(0,expectedGuests-residenceCountryKnown);
  const dobKnown=Math.min(expectedGuests,currentProfiles.filter(guest=>Boolean(guest.birthDate)).length);
  // Reservation lists do not always include DOB. If we can successfully read Cloudbeds guest
  // profiles, zero DOB values means real 0% capture rather than an unavailable integration.
  const dobCoverageStatus=expectedGuests===0||dobKnown>0||input.dobSourceAvailable===true?"AVAILABLE":"UNAVAILABLE";
  const dobUnknown=dobCoverageStatus==="AVAILABLE"?Math.max(0,expectedGuests-dobKnown):null;
  return{
    expectedGuests,
    profileRecords,
    profileMissing:Math.max(0,expectedGuests-profileRecords),
    populationComplete,
    countryKnown:residenceCountryKnown,
    countryUnknown:residenceCountryUnknown,
    nationalityKnown,nationalityUnknown,nationalityConflict,nationalityIncomplete,
    residenceCountryKnown,residenceCountryUnknown,
    dobKnown,
    dobUnknown,
    dobCoverageStatus,
    birthdayAlertsComplete:dobUnknown===null?null:populationComplete&&dobUnknown===0,
  };
}

export function guestDataHasGap(coverage:GuestDataCoverage){return coverage.profileMissing>0||(coverage.residenceCountryUnknown??coverage.countryUnknown)>0||(coverage.nationalityUnknown??0)>0||(coverage.nationalityConflict??0)>0||(coverage.nationalityIncomplete??0)>0||(coverage.dobUnknown??0)>0;}

const policy:Requirement["policy"]={
  source:"SOURCE_TRUTH",
  evidencePolicy:[],
  verificationPolicy:"SYSTEM · CLOUDBEDS",
  independentVerification:false,
  deadlinePolicy:"NONE",
  escalationPolicy:[],
};

export function buildGuestDataCompletenessRequirement(date:string,coverage:GuestDataCoverage,existing?:Requirement|null):Requirement|null{
  const gap=guestDataHasGap(coverage);
  if(!gap&&!existing)return null;
  const stamp=new Date().toISOString();
  const sourceRef=`${CONTROL_PREFIX}:${date}`;
  const key=requirementKey({propertyId:PROPERTY_ID,source:"SYSTEM",sourceRef,subjectType:"HOUSE",subjectId:sourceRef});
  const status=gap?"OPEN":"VERIFIED";
  const dobObservation=coverage.dobUnknown===null?"DOB coverage unavailable":`${coverage.dobUnknown} missing DOB`;
  const residenceUnknown=coverage.residenceCountryUnknown??coverage.countryUnknown,unresolvedNationality=(coverage.nationalityUnknown??0)+(coverage.nationalityConflict??0)+(coverage.nationalityIncomplete??0);
  const observation=`Guest data completeness · ${coverage.expectedGuests} guests · ${coverage.profileMissing} missing profile${coverage.profileMissing===1?"":"s"} · ${residenceUnknown} unknown residence countr${residenceUnknown===1?"y":"ies"} · ${unresolvedNationality} unresolved nationalit${unresolvedNationality===1?"y":"ies"} · ${dobObservation}`;
  const requiredOutcome="Current in-house guest data reaches zero missing profiles, zero unknown residence countries, and zero unresolved nationalities; DOB must also reach zero missing once Cloudbeds DOB coverage is confirmed available.";
  return{
    id:existing?.id||randomUUID(),
    key:existing?.key||key,
    propertyId:PROPERTY_ID,
    source:"SYSTEM",
    sourceRef,
    subjectType:"HOUSE",
    subjectId:sourceRef,
    observation,
    requiredOutcome:existing?.requiredOutcome||requiredOutcome,
    priority:"NORMAL",
    status,
    ownerFunction:"Front Desk",
    assignedPersonId:existing?.assignedPersonId,
    policy:existing?.policy||policy,
    evidenceIds:existing?.evidenceIds||[],
    verification:status==="VERIFIED"?{result:"VERIFIED",verifiedAt:stamp,verifiedBy:"SYSTEM · Cloudbeds source truth"}:undefined,
    createdAt:existing?.createdAt||stamp,
    updatedAt:stamp,
    satisfiedAt:status==="VERIFIED"?stamp:undefined,
  };
}

export async function syncGuestDataCompletenessControl(input:{date:string;coverage:GuestDataCoverage}):Promise<GuestDataCompletenessControl>{
  const sourceRef=`${CONTROL_PREFIX}:${input.date}`;
  const key=requirementKey({propertyId:PROPERTY_ID,source:"SYSTEM",sourceRef,subjectType:"HOUSE",subjectId:sourceRef});
  const existing=await getRequirementByKey(key);
  const next=buildGuestDataCompletenessRequirement(input.date,input.coverage,existing);
  if(!next){await autoRolloverDatedRequirementControls({operatingDate:input.date,actor:"SYSTEM · Guest data completeness rollover",successorEvidence:`Authoritative guest-data completeness source state evaluated for ${input.date}; no Requirement was required.`});return{active:false,status:"VERIFIED",requirementId:null,targetMissing:0,coverage:input.coverage};}
  const changed=!existing||existing.status!==next.status||existing.observation!==next.observation||existing.assignedPersonId!==next.assignedPersonId;
  const saved=changed?await upsertRequirement(next):existing;
  if(changed&&saved){
    await appendOperationalEvent({
      propertyId:PROPERTY_ID,
      eventType:existing?existing.status!==saved.status?"REQUIREMENT_STATUS_CHANGED":"REQUIREMENT_UPDATED":"REQUIREMENT_CREATED",
      source:"SYSTEM",
      sourceRef,
      entityType:"HOUSE",
      entityId:sourceRef,
      requirementId:saved.id,
      personId:saved.assignedPersonId,
      actor:"SYSTEM · Guest data completeness",
      correlationId:saved.key,
      payload:{
        status:saved.status,
        previousStatus:existing?.status||null,
        targetMissing:0,
        expectedGuests:input.coverage.expectedGuests,
        profileMissing:input.coverage.profileMissing,
        countryUnknown:input.coverage.countryUnknown,
        nationalityUnknown:input.coverage.nationalityUnknown,
        nationalityConflict:input.coverage.nationalityConflict,
        nationalityIncomplete:input.coverage.nationalityIncomplete,
        dobUnknown:input.coverage.dobUnknown,
        dobCoverageStatus:input.coverage.dobCoverageStatus,
      },
    });
  }
  await autoRolloverDatedRequirementControls({operatingDate:input.date,actor:"SYSTEM · Guest data completeness rollover",successorEvidence:`Current guest-data completeness Requirement ${saved?.id||sourceRef} established for ${input.date}.`});
  return{active:saved?.status!=="VERIFIED",status:saved?.status==="VERIFIED"?"VERIFIED":"OPEN",requirementId:saved?.id||null,targetMissing:0,coverage:input.coverage};
}

export async function refreshGuestDataCompletenessControl(force=false):Promise<GuestDataCompletenessControl>{
  const [guests,nationality,today]=await Promise.all([
    getCanonicalCloudbedsGuests(force),
    getCanonicalCloudbedsNationalities(force),
    getCanonicalCloudbedsToday(force),
  ]);
  const coverage=calculateGuestDataCoverage({guests:guests.data.guests,nationalities:nationality.data.nationalities,nationalityTruth:nationality.data.nationalityTruth,residenceCountries:nationality.data.residenceCountries,expectedGuests:today.data.counts.inHouseGuests,serviceDate:today.data.date});
  return syncGuestDataCompletenessControl({date:today.data.date,coverage});
}

