import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getCloudbedsDobSnapshot} from "@/server/cloudbeds-dob-snapshot";
import {calculateGuestDataCoverage} from "@/server/guest-data-completeness-control";
import {ensureCloudbedsCheckInTracking,getCloudbedsCheckInActors} from "@/server/cloudbeds-checkin-audit";
import {syncDobThreeSIfActivated} from "@/server/dob-three-s";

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
  const nationalities=nationality?.data.nationalities??result.data.nationalities;
  const expectedGuests=today?.data.counts.inHouseGuests??nationalities.totalGuests??result.data.guests.length;
  const snapshot=await getCloudbedsDobSnapshot({date:result.data.date,horizonEnd:result.data.birthdayHorizonEnd,fallbackGuests:result.data.guests,expectedGuests});
  const inHouse=snapshot.roster.guests.filter(guest=>{
   const checkIn=guest.checkIn?.slice(0,10),checkOut=guest.checkOut?.slice(0,10);
   return(!checkIn||checkIn<=result.data.date)&&(!checkOut||checkOut>result.data.date);
  });
  const missing=inHouse.filter(guest=>!guest.birthDate).sort((a,b)=>(a.checkIn||"").localeCompare(b.checkIn||"")||a.guestName.localeCompare(b.guestName));
  const guestDataCoverage=calculateGuestDataCoverage({guests:inHouse,nationalities,expectedGuests,dobSourceAvailable:snapshot.roster.diagnostics.sourceObserved,serviceDate:result.data.date});
  const dobThreeS=await syncDobThreeSIfActivated(snapshot);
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
   roster:{source:"canonical-dob-snapshot",rows:inHouse.length,expectedGuests,shortfall:Math.max(0,expectedGuests-inHouse.length),status:snapshot.status,lastAttemptAt:snapshot.lastAttemptAt},
   tracking,
   governedRequirement:dobThreeS?{id:dobThreeS.requirementId,standardId:"std-frontdesk-dob-capture",standardVersion:1,status:dobThreeS.evaluation.auditResult==="COMPLIANT"?"VERIFIED":"OPEN",auditResult:dobThreeS.evaluation.auditResult,missing:dobThreeS.evaluation.missing,unknown:dobThreeS.evaluation.unknown,freshness:dobThreeS.evaluation.freshness}:null,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"DOB detail unavailable."},{status:502,headers:{"cache-control":"no-store"}});
 }
}
