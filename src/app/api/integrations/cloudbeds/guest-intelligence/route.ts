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
import {previewGuestFixturesAllowed} from "@/server/preview-guest-fixtures";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";

export const runtime="nodejs";
 export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const dayMs=86400000;
const daysBetween=(from:string,to:string)=>Math.round((new Date(`${to}T00:00:00Z`).getTime()-new Date(`${from}T00:00:00Z`).getTime())/dayMs);

export async function GET(){
 const store=await cookies();
 const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  const canViewGuests=await userHasPermissionResolved(user,"GUEST_VIEW");
 const canViewPreviewAsBar=previewGuestFixturesAllowed()&&await userHasPermissionResolved(user,"BAR_VIEW");
 if(!canViewGuests&&!canViewPreviewAsBar)return permissionDenied("GUEST_VIEW");
 try{
  const result=await getCanonicalCloudbedsGuests();
  if(result.data.source==="SYNTHETIC_PREVIEW"){
   const guestDataCoverage=calculateGuestDataCoverage({guests:result.data.guests,nationalities:result.data.nationalities,expectedGuests:result.data.guests.length,dobSourceAvailable:true});
   return Response.json({...result.data,birthdayPlanning:{},travelParty:null,dobDiagnostics:null,dobRosterDiagnostics:{source:"synthetic-preview",rows:result.data.guests.length,expectedGuests:result.data.guests.length,shortfall:0},birthdayDobDiagnostics:null,guestDataCoverage,guestDataControl:null,sync:result.sync},{headers:{"cache-control":"no-store"}});
  }
  const [nationality,today,travelParty]=await Promise.all([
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
  const birthdayHorizon=await getCloudbedsBirthdayHorizon(result.data.date,result.data.birthdayHorizonEnd).catch(()=>null);
  const currentBirthdayCandidates=inHouseRoster.guests.map(guest=>{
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
   dobDiagnostics:inHouseRoster.diagnostics.dob,
   dobRosterDiagnostics:{source:inHouseRoster.diagnostics.source,rows:inHouseRoster.guests.length,expectedGuests,shortfall:Math.max(0,expectedGuests-inHouseRoster.guests.length)},
   birthdayDobDiagnostics:birthdayHorizon?.diagnostics??null,
   guestDataCoverage,
   guestDataControl,
   sync:result.sync,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return cloudbedsFailureResponse(error,"Guest intelligence unavailable.")!;
 }
}

