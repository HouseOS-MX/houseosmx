import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {birthdayDateWithinStay} from "@/server/cloudbeds-guest-intelligence";
import {enrichCloudbedsGuestDobs,type DobDiagnostics} from "@/server/cloudbeds-dob";
import {getCloudbedsBirthdayHorizon} from "@/server/cloudbeds-birthday-horizon";
import {getBirthdayPartyContexts,getCloudbedsTravelPartySummary} from "@/server/cloudbeds-travel-party";
import {calculateGuestDataCoverage,syncGuestDataCompletenessControl} from "@/server/guest-data-completeness-control";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const dayMs=86400000;
const daysBetween=(from:string,to:string)=>Math.round((new Date(`${to}T00:00:00Z`).getTime()-new Date(`${from}T00:00:00Z`).getTime())/dayMs);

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

  // DOB coverage is intentionally scoped to the current guest population only.
  const fallbackDiagnostics:DobDiagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:result.data.guests.some(guest=>Boolean(guest.birthDate))};
  const dob=await enrichCloudbedsGuestDobs(result.data.guests).catch(()=>({guests:result.data.guests,diagnostics:fallbackDiagnostics}));
  const nationalities=nationality?.data.nationalities??result.data.nationalities;
  const expectedGuests=today?.data.counts.inHouseGuests??nationalities.totalGuests??dob.guests.length;
  const guestDataCoverage=calculateGuestDataCoverage({guests:dob.guests,nationalities,expectedGuests,dobSourceAvailable:dob.diagnostics.sourceObserved});
  const guestDataControl=today&&nationality?await syncGuestDataCompletenessControl({date:today.data.date,coverage:guestDataCoverage}).catch(()=>null):null;

  // Birthday intelligence is a separate forward-looking seven-day scan. It enriches
  // current stays plus arrivals in the horizon from Cloudbeds guest profiles.
  const birthdayHorizon=await getCloudbedsBirthdayHorizon(result.data.date,result.data.birthdayHorizonEnd).catch(()=>null);
  const currentBirthdayCandidates=dob.guests.map(guest=>{
   const birthdayDate=birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,result.data.date,result.data.birthdayHorizonEnd);
   return{...guest,birthdayDate,birthdayToday:birthdayDate===result.data.date,birthdayInDays:birthdayDate?daysBetween(result.data.date,birthdayDate):null};
  }).filter(guest=>guest.birthdayDate!==null);
  const birthdayMap=new Map<string,(typeof result.data.upcomingBirthdays)[number]>();
  for(const guest of birthdayHorizon?.upcomingBirthdays??result.data.upcomingBirthdays)birthdayMap.set(`${guest.reservationID}:${guest.guestID||guest.guestName}`,guest);
  for(const guest of currentBirthdayCandidates)birthdayMap.set(`${guest.reservationID}:${guest.guestID||guest.guestName}`,guest);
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
   dobDiagnostics:dob.diagnostics,
   birthdayDobDiagnostics:birthdayHorizon?.diagnostics??null,
   guestDataCoverage,
   guestDataControl,
   sync:result.sync,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"Guest intelligence unavailable."},{status:502,headers:{"cache-control":"no-store"}});
 }
}
