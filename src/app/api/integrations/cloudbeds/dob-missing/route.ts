import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {enrichCloudbedsGuestDobs,type DobDiagnostics} from "@/server/cloudbeds-dob";
import {isCurrentInHouseGuest} from "@/server/cloudbeds-guest-intelligence";
import {calculateGuestDataCoverage} from "@/server/guest-data-completeness-control";
import {ensureCloudbedsCheckInTracking,getCloudbedsCheckInActors} from "@/server/cloudbeds-checkin-audit";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(){
 const store=await cookies();
 const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");
 try{
  const [result,nationality,today]=await Promise.all([
   getCanonicalCloudbedsGuests(),
   getCanonicalCloudbedsNationalities().catch(()=>null),
   getCanonicalCloudbedsToday().catch(()=>null),
  ]);
  const fallbackDiagnostics:DobDiagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:result.data.guests.some(guest=>Boolean(guest.birthDate))};
  const dob=await enrichCloudbedsGuestDobs(result.data.guests).catch(()=>({guests:result.data.guests,diagnostics:fallbackDiagnostics}));
  const inHouse=dob.guests.filter(guest=>isCurrentInHouseGuest(guest,result.data.date));
  const missing=inHouse.filter(guest=>!guest.birthDate).sort((a,b)=>(a.checkIn||"").localeCompare(b.checkIn||"")||a.guestName.localeCompare(b.guestName));
  const nationalities=nationality?.data.nationalities??result.data.nationalities;
  const expectedGuests=today?.data.counts.inHouseGuests??nationalities.totalGuests??inHouse.length;
  const guestDataCoverage=calculateGuestDataCoverage({guests:inHouse,nationalities,expectedGuests,dobSourceAvailable:dob.diagnostics.sourceObserved});
  const [actors,tracking]=await Promise.all([
   getCloudbedsCheckInActors(missing.map(guest=>guest.reservationID)),
   ensureCloudbedsCheckInTracking(),
  ]);
  const missingGuests=missing.map(guest=>({
   reservationID:guest.reservationID,
   guestID:guest.guestID,
   guestName:guest.guestName,
   checkIn:guest.checkIn,
   checkOut:guest.checkOut,
   dobStatus:"MISSING" as const,
   checkInAudit:actors[guest.reservationID]??{reservationID:guest.reservationID,checkedInAt:null,actorType:null,actorID:null,actorName:null,attribution:"HISTORY_NOT_CAPTURED" as const},
  }));
  const expectedMissing=guestDataCoverage.dobUnknown??missingGuests.length;
  return Response.json({
   ok:true,
   date:result.data.date,
   asOf:new Date().toISOString(),
   source:"CLOUDBEDS_PMS",
   coverage:guestDataCoverage,
   missingGuests,
   identifiedMissingCount:missingGuests.length,
   unattributedMissingCount:Math.max(0,expectedMissing-missingGuests.length),
   tracking,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"DOB detail unavailable."},{status:502,headers:{"cache-control":"no-store"}});
 }
}
