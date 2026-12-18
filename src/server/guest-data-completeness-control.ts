import {dobGapSummary} from '@/domain/dob-unresolved-positions';
import {randomUUID} from "node:crypto";
import type {Requirement} from "@/domain/requirement";
import {requirementKey} from "@/domain/requirement";
import type {CloudbedsGuestIntelligence,GuestNationalitySummary,GuestTruthCounts} from "@/server/cloudbeds-guest-intelligence";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {appendOperationalEvent,getRequirementByKey,upsertRequirement} from "@/server/binding-store";
import {autoRolloverDatedRequirementControls} from "@/server/dated-requirement-control-rollover";
import {reconcileCurrentDobProfiles} from "@/server/cloudbeds-dob-population";
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';
import {readCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';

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
  dobCoverageStatus:"AVAILABLE"|"PARTIAL"|"UNAVAILABLE";
  dobIdentifiedMissing?:number;
  dobUnresolved?:number|null;
  dobCoverage?:CurrentDobCoverage;
  birthdayAlertsComplete:boolean|null;
};

export type GuestDataCompletenessControl={
  active:boolean;
  status:"OPEN"|"WAITING_DEPENDENCY"|"VERIFIED";
  requirementId:string|null;
  targetMissing:number;
  coverage:GuestDataCoverage;
};

export function calculateGuestDataCoverage(input:{guests:CloudbedsGuestIntelligence["guests"];nationalities:GuestNationalitySummary;guestCountriesRepresented?:Pick<GuestNationalitySummary,"representedGuests">;nationalityTruth?:GuestTruthCounts;residenceCountries?:GuestNationalitySummary;expectedGuests:number;dobSourceAvailable?:boolean;serviceDate?:string;dobCoverage?:CurrentDobCoverage}):GuestDataCoverage{
  // Country/context coverage retains its existing PMS reservation-position basis.
  // Only nested DOB coverage reconciles repeated guest identities.
  const sourceExpected=input.dobCoverage?.reservationGuestPositions??input.expectedGuests;
  const expectedGuests=Math.max(0,Math.round(Number.isFinite(sourceExpected)?sourceExpected:0));
  const currentProfiles=reconcileCurrentDobProfiles(input.guests);
  const profileRecords=Math.min(expectedGuests,currentProfiles.length);
  const populationComplete=currentProfiles.length===expectedGuests;
  const nationalityKnown=Math.min(expectedGuests,Math.max(0,input.nationalityTruth?.KNOWN??input.nationalities.representedGuests));
  const nationalityConflict=Math.min(expectedGuests,Math.max(0,input.nationalityTruth?.CONFLICT??0));
  const nationalityIncomplete=Math.min(expectedGuests,Math.max(0,input.nationalityTruth?.INCOMPLETE??0));
  const nationalityUnknown=Math.max(0,expectedGuests-nationalityKnown-nationalityConflict-nationalityIncomplete);
  const residenceCountryKnown=Math.min(expectedGuests,Math.max(0,input.residenceCountries?.representedGuests??0));
  const residenceCountryUnknown=Math.max(0,expectedGuests-residenceCountryKnown);
  // Use the per-guest union, never the sum of two potentially overlapping counts.
  const countryKnown=Math.min(expectedGuests,Math.max(0,input.guestCountriesRepresented?.representedGuests??Math.max(nationalityKnown,residenceCountryKnown)));
  const dobKnown=Math.min(expectedGuests,currentProfiles.filter(guest=>Boolean(guest.birthDate)).length);
  // Reservation lists do not always include DOB. If we can successfully read Cloudbeds guest
  // profiles, zero DOB values means real 0% capture rather than an unavailable integration.
  const dobCoverageStatus=expectedGuests===0||dobKnown>0||input.dobSourceAvailable===true?"AVAILABLE":"UNAVAILABLE";
  const dobUnknown=dobCoverageStatus==="AVAILABLE"&&populationComplete?currentProfiles.filter(guest=>!guest.birthDate).length:null;
  return{
    expectedGuests,
    profileRecords,
    profileMissing:Math.max(0,expectedGuests-profileRecords),
    populationComplete:input.dobCoverage?.populationComplete??populationComplete,
    countryKnown,
    countryUnknown:expectedGuests-countryKnown,
    nationalityKnown,nationalityUnknown,nationalityConflict,nationalityIncomplete,
    residenceCountryKnown,residenceCountryUnknown,
    dobKnown:input.dobCoverage?.dobKnown??dobKnown,
    dobUnknown:input.dobCoverage?input.dobCoverage.dobUnknown:dobUnknown,
    dobCoverageStatus:input.dobCoverage?.dobCoverageStatus??(dobCoverageStatus==='AVAILABLE'&&!populationComplete?'PARTIAL':dobCoverageStatus),
    birthdayAlertsComplete:input.dobCoverage?input.dobCoverage.birthdayAlertsComplete:dobCoverageStatus==='UNAVAILABLE'?null:populationComplete&&dobUnknown===0,
    ...(input.dobCoverage?{dobCoverage:input.dobCoverage,dobIdentifiedMissing:input.dobCoverage.dobIdentifiedMissing,dobUnresolved:input.dobCoverage.dobUnresolved}:{}),
  };
}

export function guestDataHasGap(coverage:GuestDataCoverage){return (!coverage.dobCoverage&&coverage.profileMissing>0)||coverage.countryUnknown>0||(coverage.nationalityConflict??0)>0||(coverage.nationalityIncomplete??0)>0||(coverage.dobIdentifiedMissing??coverage.dobUnknown??0)>0;}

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
  const status=gap?"OPEN":coverage.dobCoverage&&!coverage.dobCoverage.populationComplete?"WAITING_DEPENDENCY":"VERIFIED";
  const dobObservation=coverage.dobCoverageStatus==='AVAILABLE'?`${coverage.dobKnown}/${coverage.dobCoverage?.expectedGuests??coverage.expectedGuests} current guests have DOB · ${dobGapSummary(coverage)}`:"Authoritative current in-house population unavailable; DOB coverage unavailable";
  const unresolved=coverage.countryUnknown;
  const observation=`Guest data completeness · ${coverage.expectedGuests} guests · ${coverage.profileMissing} unresolved profile position${coverage.profileMissing===1?"":"s"} · ${unresolved} unresolved guest countr${unresolved===1?"y":"ies"} (nationality or residence) · ${dobObservation}`;
  const requiredOutcome="Capture DOB for current in-house guests without DOB and check profiles missing both nationality and country of residence. An incomplete guest roster requires source reconciliation; anonymous headcount differences are not Front Desk capture work.";
  return{
    id:existing?.id||randomUUID(),
    key:existing?.key||key,
    propertyId:PROPERTY_ID,
    source:"SYSTEM",
    sourceRef,
    subjectType:"HOUSE",
    subjectId:sourceRef,
    observation,
    requiredOutcome,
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
  const changed=!existing||existing.status!==next.status||existing.observation!==next.observation||existing.requiredOutcome!==next.requiredOutcome||existing.assignedPersonId!==next.assignedPersonId;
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
  return{active:saved?.status!=="VERIFIED",status:saved?.status==="VERIFIED"?"VERIFIED":saved?.status==='WAITING_DEPENDENCY'?'WAITING_DEPENDENCY':"OPEN",requirementId:saved?.id||null,targetMissing:0,coverage:input.coverage};
}

export async function refreshGuestDataCompletenessControl(force=false):Promise<GuestDataCompletenessControl>{
  const [guests,nationality,today]=await Promise.all([
    getCanonicalCloudbedsGuests(force),
    getCanonicalCloudbedsNationalities(force),
    getCanonicalCloudbedsToday(force),
  ]);
  const dob=await readCurrentDobCoverage(today.data.date);
  const coverage=calculateGuestDataCoverage({guests:dob.guests,nationalities:nationality.data.nationalities,nationalityTruth:nationality.data.nationalityTruth,residenceCountries:nationality.data.residenceCountries,guestCountriesRepresented:nationality.data.guestCountriesRepresented,expectedGuests:dob.coverage.expectedGuests,serviceDate:today.data.date,dobCoverage:dob.coverage});
  return syncGuestDataCompletenessControl({date:today.data.date,coverage});
}
