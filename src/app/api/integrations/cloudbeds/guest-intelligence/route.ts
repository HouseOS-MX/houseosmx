import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {birthdayDateWithinStay} from "@/server/cloudbeds-guest-intelligence";
import {enrichCloudbedsGuestDobs,type DobDiagnostics} from "@/server/cloudbeds-dob";
import {getCloudbedsInHouseGuestRoster} from "@/server/cloudbeds-inhouse-guest-roster";
import {getCloudbedsBirthdayHorizon} from "@/server/cloudbeds-birthday-horizon";
import {getBirthdayPartyContexts,getCloudbedsTravelPartySummary} from "@/server/cloudbeds-travel-party";
import {calculateGuestDataCoverage,syncGuestDataCompletenessControl} from "@/server/guest-data-completeness-control";
import {readDailyBriefSnapshot} from "@/server/daily-house-brief-snapshot";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const dayMs=86400000;
const daysBetween=(from:string,to:string)=>Math.round((new Date(`${to}T00:00:00Z`).getTime()-new Date(`${from}T00:00:00Z`).getTime())/dayMs);
const guestKey=(reservationID:string,guestID:string|null|undefined,guestName:string)=>`${reservationID}:${guestID||guestName}`;

export async function GET(){
 const store=await cookies();
 const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");
 try{
  const [result,nationality,today,travelParty]=await Promise.all([
   getCanonicalCloudbedsGuests(),
   getCanonicalCloudbedsNationalities().catch(()=>null),
   getCanonicalCloudbedsToday().catch(()=>null),
   getCloudbedsTravelPartySummary().catch(()=>null),
  ]);

  // The response guest feed remains available for the broader Guest Intelligence UI,
  // but DOB coverage is calculated from Cloudbeds' guest-level in-house roster.
  const fallbackDiagnostics:DobDiagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:result.data.guests.some(guest=>Boolean(guest.birthDate))};
  const dob=await enrichCloudbedsGuestDobs(result.data.guests).catch(()=>({guests:result.data.guests,diagnostics:fallbackDiagnostics}));
  const inHouseRoster=await getCloudbedsInHouseGuestRoster(result.data.guests,result.data.date).catch(()=>({guests:dob.guests,diagnostics:{source:"canonical-fallback" as const,rosterRows:dob.guests.length,fallbackRows:dob.guests.length,mergedRows:dob.guests.length,dob:dob.diagnostics}}));
  const nationalities=nationality?.data.nationalities??result.data.nationalities;
  const expectedGuests=today?.data.counts.inHouseGuests??nationalities.totalGuests??inHouseRoster.guests.length;
  const guestDataCoverage=calculateGuestDataCoverage({guests:inHouseRoster.guests,nationalities,expectedGuests,dobSourceAvailable:inHouseRoster.diagnostics.dob.sourceObserved});
  const guestDataControl=today&&nationality?await syncGuestDataCompletenessControl({date:today.data.date,coverage:guestDataCoverage}).catch(()=>null):null;

  // Birthday intelligence is a separate forward-looking seven-day scan. It enriches
  // current stays plus arrivals in the horizon from Cloudbeds guest profiles.
  // Freshness must not erase a previously confirmed birthday merely because a later
  // enrichment pass returned a null DOB. Current explicit DOB data still wins.
  const [birthdayHorizon,priorBrief]=await Promise.all([
   getCloudbedsBirthdayHorizon(result.data.date,result.data.birthdayHorizonEnd).catch(()=>null),
   readDailyBriefSnapshot(result.data.date).catch(()=>null),
  ]);
  const currentBirthdayCandidates=inHouseRoster.guests.map(guest=>{
   const birthdayDate=birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,result.data.date,result.data.birthdayHorizonEnd);
   return{...guest,birthdayDate,birthdayToday:birthdayDate===result.data.date,birthdayInDays:birthdayDate?daysBetween(result.data.date,birthdayDate):null};
  }).filter(guest=>guest.birthdayDate!==null);
  const birthdayMap=new Map<string,(typeof result.data.upcomingBirthdays)[number]>();
  for(const guest of result.data.upcomingBirthdays??[])birthdayMap.set(guestKey(guest.reservationID,guest.guestID,guest.guestName),guest);
  for(const guest of birthdayHorizon?.upcomingBirthdays??[])birthdayMap.set(guestKey(guest.reservationID,guest.guestID,guest.guestName),guest);
  for(const guest of currentBirthdayCandidates)birthdayMap.set(guestKey(guest.reservationID,guest.guestID,guest.guestName),guest);

  const currentGuestMap=new Map(dob.guests.map(guest=>[guestKey(guest.reservationID,guest.guestID,guest.guestName),guest] as const));
  for(const priorGuest of priorBrief?.data.guests?.upcomingBirthdays??[]){
   const key=guestKey(priorGuest.reservationID,priorGuest.guestID,priorGuest.guestName);
   if(birthdayMap.has(key)||!priorGuest.birthdayDate)continue;
   const currentGuest=currentGuestMap.get(key);
   if(!currentGuest||currentGuest.birthDate)continue;
   if(priorGuest.birthdayDate<result.data.date||priorGuest.birthdayDate>result.data.birthdayHorizonEnd)continue;
   if(currentGuest.checkIn>priorGuest.birthdayDate||currentGuest.checkOut<priorGuest.birthdayDate)continue;
   birthdayMap.set(key,{
    ...priorGuest,
    ...currentGuest,
    birthDate:priorGuest.birthDate,
    birthdayDate:priorGuest.birthdayDate,
    birthdayToday:priorGuest.birthdayDate===result.data.date,
    birthdayInDays:daysBetween(result.data.date,priorGuest.birthdayDate),
   });
  }

  const upcomingBirthdays=[...birthdayMap.values()].sort((a,b)=>(a.birthdayDate||"").localeCompare(b.birthdayDate||"")||a.guestName.localeCompare(b.guestName));
  const birthdays=upcomingBirthdays.filter(guest=>guest.birthdayToday);
  const birthdayPlanning=await getBirthdayPartyContexts(upcomingBirthdays).catch(()=>({}));

  return Response.json({
   ...result.data,
   guests:dob.guests,
   birthdays,
   upcomingBirthdays,
   birthdayPlanning,
   ...(nationality?{nationalities:nationality.data.nationalities,nationalityDiagnostics:nationality.data.diagnostics}:{}),
   travelParty,
   dobDiagnostics:inHouseRoster.diagnostics.dob,
   dobRosterDiagnostics:{source:inHouseRoster.diagnostics.source,rows:inHouseRoster.guests.length,expectedGuests,shortfall:Math.max(0,expectedGuests-inHouseRoster.guests.length)},
   birthdayDobDiagnostics:birthdayHorizon?.diagnostics??null,
   guestDataCoverage,
   guestDataControl,
   sync:result.sync,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"Guest intelligence unavailable."},{status:502,headers:{"cache-control":"no-store"}});
 }
}
