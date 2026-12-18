import {summarizeReturningGuests} from '@/domain/returning-guests';
import {captureReturningArrivalsBaseline,type ReturningArrivalsBaseline} from '@/domain/returning-arrivals';
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {cloudbedsDepartureSubjects,reconcileCloudbedsTodaySnapshot} from "@/server/cloudbeds-departures";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {birthdayHorizonEnd,mergeBirthdayContinuity} from "@/lib/guest-birthday-continuity";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {CloudbedsGuestIntelligence,GuestCountriesRepresented,GuestNationalitySummary} from "@/server/cloudbeds-guest-intelligence";
import {readCloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import type {CurrentDobCoverage} from '@/server/cloudbeds-dob-population';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const MAX_SNAPSHOT_BYTES=350_000;
const scopeFor=(date:string)=>`daily-house-brief:${date}`;
const canonicalScope=(domain:string)=>`canonical:${PROPERTY_ID}:${domain}`;

export type DailyBriefTurnover={
 ok:true;date:string;scheduledUnits:number;plannedUnits:number;releasedUnits:number;pendingDepartureUnits:number;extendedUnits:number;
};
export type DailyBriefReturningGuest=Pick<CloudbedsGuestIntelligence["guests"][number],"reservationID"|"guestID"|"guestName"|"checkIn"|"checkOut"|"stayCount"|"lastStayDate"|"returningHistory">;
export type DailyBriefGuestData={
 ok:true;date:string;birthdayHorizonDays:number;upcomingBirthdays:CloudbedsGuestIntelligence["upcomingBirthdays"];
 returningGuests?:DailyBriefReturningGuest[];returningGuestsStatus?:CloudbedsGuestIntelligence["returningGuestsStatus"];
 returningArrivalsBaseline?:ReturningArrivalsBaseline|null;
 nationalities:GuestNationalitySummary;
 residenceCountries?:GuestNationalitySummary;
 guestCountriesRepresented?:GuestCountriesRepresented;
 nationalityTruth?:{KNOWN:number;UNKNOWN:number;CONFLICT:number;INCOMPLETE:number;total:number};
 guestDataCoverage:{expectedGuests:number;dobKnown:number;dobUnknown:number|null;dobCoverageStatus:"AVAILABLE"|"PARTIAL"|"UNAVAILABLE";dobIdentifiedMissing?:number;dobUnresolved?:number|null;dobCoverage?:CurrentDobCoverage;countryUnknown?:number;nationalityUnresolved?:number;residenceCountryUnknown?:number};
};
export type DailyBriefData={today:CloudbedsTodaySnapshot|null;turnover:DailyBriefTurnover|null;guests:DailyBriefGuestData|null};
export type DailyBriefSnapshot={version:1;date:string;generatedAt:string;refreshedAt:string;data:DailyBriefData};

type StoredCanonical<T>={schemaVersion:1;data:T;syncedAt:string};
type NationalityCanonical={date?:string;nationalities:GuestNationalitySummary;residenceCountries?:GuestNationalitySummary;guestCountriesRepresented?:GuestCountriesRepresented;nationalityTruth?:{KNOWN:number;UNKNOWN:number;CONFLICT:number;INCOMPLETE:number;total:number}};

export function mexicoOperatingDate(){
 return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
}

/** Mexico City no longer observes DST; 07:00 local is 13:00 UTC. */
export function morningBoundaryIso(date:string){return `${date}T13:00:00.000Z`;}

function storedCanonical<T>(value:unknown):StoredCanonical<T>|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<StoredCanonical<T>>;
 if(row.schemaVersion!==1||typeof row.syncedAt!=="string"||!("data" in row))return null;
 return row as StoredCanonical<T>;
}

export function dailyBriefSnapshot(value:unknown,date:string):DailyBriefSnapshot|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<DailyBriefSnapshot>;
 if(row.version!==1||row.date!==date||typeof row.generatedAt!=="string"||typeof row.refreshedAt!=="string")return null;
 if(!row.data||typeof row.data!=="object"||Array.isArray(row.data))return null;
 const data=row.data as Partial<DailyBriefData>;
 return{version:1,date,generatedAt:row.generatedAt,refreshedAt:row.refreshedAt,data:{today:data.today??null,turnover:data.turnover??null,guests:data.guests??null}};
}

async function canonicalData<T>(domain:string){
 const document=await getSharedDocument(canonicalScope(domain));
 return storedCanonical<T>(document?.state)?.data??null;
}

function turnoverFromToday(today:CloudbedsTodaySnapshot):DailyBriefTurnover{
 const subjects=cloudbedsDepartureSubjects(today);
 const extendedUnits=subjects.filter(subject=>subject.state==="EXTENDED").length;
 const releasedUnits=subjects.filter(subject=>subject.state==="DEPARTED").length;
 const pendingDepartureUnits=subjects.filter(subject=>subject.state==="OVERDUE").length;
 const scheduledUnits=subjects.length;
 return{ok:true,date:today.date,scheduledUnits,plannedUnits:Math.max(0,scheduledUnits-extendedUnits),releasedUnits,pendingDepartureUnits,extendedUnits};
}

function compactGuestData(guest:CloudbedsGuestIntelligence,today:CloudbedsTodaySnapshot|null,nationalityCanonical:NationalityCanonical|null,dob:CurrentDobCoverage):DailyBriefGuestData{
 const expectedGuests=Math.max(0,today?.counts.inHouseGuests??guest.nationalities.totalGuests??guest.guests.length);
 const sourceNationalities=nationalityCanonical?.nationalities??guest.nationalities;
 const representedGuests=Math.min(expectedGuests,Math.max(0,sourceNationalities.representedGuests));
 const nationalities:GuestNationalitySummary={...sourceNationalities,representedGuests,totalGuests:expectedGuests,unknownGuests:Math.max(0,expectedGuests-representedGuests)};
 const sourceGuestCountries=nationalityCanonical?.guestCountriesRepresented??guest.guestCountriesRepresented;
 const countryRepresented=Math.min(expectedGuests,Math.max(0,sourceGuestCountries?.representedGuests??0));
 const explicit=Math.min(countryRepresented,sourceGuestCountries?.fromExplicitNationality??0);
 const guestCountriesRepresented=sourceGuestCountries?{...sourceGuestCountries,representedGuests:countryRepresented,totalGuests:expectedGuests,unknownGuests:Math.max(0,expectedGuests-countryRepresented),uniqueCountries:sourceGuestCountries.countries.length,fromExplicitNationality:explicit,fromResidenceFallback:Math.min(Math.max(0,countryRepresented-explicit),sourceGuestCountries.fromResidenceFallback)}:undefined;
 const returningSummary=summarizeReturningGuests(guest);
 let returningArrivalsBaseline:ReturningArrivalsBaseline|null=null;
 try{if(today)returningArrivalsBaseline=captureReturningArrivalsBaseline({date:guest.date,propertyId:PROPERTY_ID,today,guests:guest});}catch{/* Explicit null remains an unavailable baseline, never a fabricated empty list. */}
 const returningGuests=returningSummary.guests.map(row=>({reservationID:row.reservationID,guestID:row.guestID,guestName:row.guestName,checkIn:row.checkIn,checkOut:row.checkOut,stayCount:row.stayCount,lastStayDate:row.lastStayDate,...(row.returningHistory?{returningHistory:row.returningHistory}:{})})).sort((a,b)=>(a.checkIn||"").localeCompare(b.checkIn||"")||a.guestName.localeCompare(b.guestName)).slice(0,8);
 return{
  ok:true,
  date:guest.date,
  birthdayHorizonDays:guest.birthdayHorizonDays,
  upcomingBirthdays:guest.upcomingBirthdays||[],
  returningGuests,
  returningGuestsStatus:returningSummary.status,
  returningArrivalsBaseline,
  nationalities,
  residenceCountries:nationalityCanonical?.residenceCountries,
  guestCountriesRepresented,
  nationalityTruth:nationalityCanonical?.nationalityTruth,
  guestDataCoverage:{expectedGuests:dob.expectedGuests,dobKnown:dob.dobKnown,dobUnknown:dob.dobUnknown,dobCoverageStatus:dob.dobCoverageStatus,dobCoverage:dob,dobIdentifiedMissing:dob.dobIdentifiedMissing,dobUnresolved:dob.dobUnresolved,countryUnknown:guestCountriesRepresented?.unknownGuests,nationalityUnresolved:nationalityCanonical?.nationalityTruth?(nationalityCanonical.nationalityTruth.UNKNOWN+nationalityCanonical.nationalityTruth.CONFLICT+nationalityCanonical.nationalityTruth.INCOMPLETE):nationalities.unknownGuests,residenceCountryUnknown:nationalityCanonical?.residenceCountries?Math.max(0,expectedGuests-nationalityCanonical.residenceCountries.representedGuests):undefined},
 };
}

export async function readDailyBriefSnapshot(date:string){
 const document=await getSharedDocument(scopeFor(date));
 return dailyBriefSnapshot(document?.state,date);
}

export async function saveDailyBriefSnapshot(date:string,data:DailyBriefData,actor="SYSTEM · Daily House Brief"){
 if(!data.today&&!data.turnover&&!data.guests)return null;
 if(Buffer.byteLength(JSON.stringify(data),"utf8")>MAX_SNAPSHOT_BYTES)throw new Error("Daily Brief snapshot is unexpectedly large.");
 const scope=scopeFor(date),now=new Date().toISOString();
 for(let attempt=0;attempt<3;attempt++){
  const current=await getSharedDocument(scope),prior=dailyBriefSnapshot(current?.state,date);
  const next:DailyBriefSnapshot={version:1,date,generatedAt:prior?.generatedAt||now,refreshedAt:now,data};
  const saved=await saveSharedDocument(scope,next,current?.revision||0,actor);
  if(saved.ok)return next;
 }
 return null;
}

/**
 * Force-refreshes the two Cloudbeds source domains needed for the morning
 * operating picture. A same-date cache from before the 07:00 boundary is not
 * sufficient: both source synchronizations must be LIVE and at/after 07:00.
 */
export async function refreshDailyBriefSnapshotFromFreshSources(date:string,actor="SYSTEM · Daily House Brief fresh source snapshot"){
 const prior=await readDailyBriefSnapshot(date);
 let todayResult,guestResult;
 try{
  [todayResult,guestResult]=await Promise.all([getCanonicalCloudbedsToday(true),getCanonicalCloudbedsGuests(true)]);
 }catch{return null;}
 const boundary=Date.parse(morningBoundaryIso(date));
 const todaySynced=Date.parse(todayResult.sync.syncedAt),guestSynced=Date.parse(guestResult.sync.syncedAt);
 if(todayResult.sync.freshness!=="LIVE"||guestResult.sync.freshness!=="LIVE")return null;
 if(!Number.isFinite(todaySynced)||!Number.isFinite(guestSynced)||todaySynced<boundary||guestSynced<boundary)return null;
 if(todayResult.data.date!==date||guestResult.data.date!==date)return null;

 const today=reconcileCloudbedsTodaySnapshot(todayResult.data);
 const turnover=turnoverFromToday(today);
 const dob=projectCurrentDobCoverage(today,await readCloudbedsDobSnapshot(date),guestResult.data.guests,guestResult.sync.syncedAt).coverage;
 const guests=compactGuestData(guestResult.data,today,null,dob);
 guests.upcomingBirthdays=mergeBirthdayContinuity({
  liveBirthdays:guests.upcomingBirthdays,
  liveGuests:guestResult.data.guests,
  priorBirthdays:prior?.data.guests?.upcomingBirthdays??[],
  operatingDate:date,
  horizonEnd:birthdayHorizonEnd(date,guests.birthdayHorizonDays),
 });
 return saveDailyBriefSnapshot(date,{today,turnover,guests},actor);
}

/**
 * Legacy bootstrap used outside the immutable publisher. The 07:05 publisher
 * does not trust this path for readiness; it uses the forced fresh-source path
 * above so a pre-07:00 canonical cache can never become the morning record.
 */
export async function seedDailyBriefSnapshot(date:string,actor="SYSTEM · Daily House Brief seed"){
 const existing=await readDailyBriefSnapshot(date);
 if(existing)return existing;
 const [todayRaw,guestRaw,nationalityRaw]=await Promise.all([
  canonicalData<CloudbedsTodaySnapshot>("pms-today"),
  canonicalData<CloudbedsGuestIntelligence>("guests-current-v5"),
  canonicalData<NationalityCanonical>("guest-nationalities-current-v6"),
 ]);
 const today=todayRaw&&todayRaw.date===date?reconcileCloudbedsTodaySnapshot(todayRaw):null;
 const turnover=todayRaw&&todayRaw.date===date?turnoverFromToday(todayRaw):null;
 const currentNationality=nationalityRaw&&(!nationalityRaw.date||nationalityRaw.date===date)?nationalityRaw:null;
 const guests=guestRaw&&guestRaw.date===date?compactGuestData(guestRaw,today,currentNationality,projectCurrentDobCoverage(today,await readCloudbedsDobSnapshot(date),guestRaw.guests).coverage):null;
 return saveDailyBriefSnapshot(date,{today,turnover,guests},actor);
}
