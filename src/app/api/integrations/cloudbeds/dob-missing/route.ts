import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getCloudbedsDobSnapshot} from "@/server/cloudbeds-dob-snapshot";
import {calculateGuestDataCoverage} from "@/server/guest-data-completeness-control";
import {readCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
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
  const dobProjection=await readCurrentDobCoverage(result.data.date),inHouse=dobProjection.guests;
  if(dobProjection.coverage.dobCoverageStatus!=='AVAILABLE')throw new Error('Authoritative current in-house PMS population unavailable. DOB coverage and current guest details cannot be established.');
  const missing=[...dobProjection.missingGuests].sort((a,b)=>(a.checkIn||"").localeCompare(b.checkIn||"")||a.guestName.localeCompare(b.guestName));
  const guestDataCoverage=calculateGuestDataCoverage({guests:inHouse,nationalities,expectedGuests:dobProjection.coverage.expectedGuests,serviceDate:result.data.date,dobCoverage:dobProjection.coverage});
  const dobThreeS=await syncDobThreeSIfActivated(snapshot,dobProjection);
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
  return Response.json({
   ok:true,
   date:result.data.date,
   asOf:new Date().toISOString(),
   source:"CLOUDBEDS_PMS",
   coverage:guestDataCoverage,
   missingGuests,
   identifiedMissingCount:missingGuests.length,
   unattributedMissingCount:dobProjection.coverage.dobUnresolved??0,
   unresolvedDobCount:dobProjection.coverage.dobUnresolved,
   roster:{source:"canonical-dob-snapshot",rows:inHouse.length,expectedGuests:dobProjection.coverage.expectedGuests,shortfall:dobProjection.coverage.profileMissing,status:dobProjection.coverage.sourceStatus,lastAttemptAt:dobProjection.coverage.dobAttemptAsOf},
   tracking,
   governedRequirement:dobThreeS?{id:dobThreeS.requirementId,standardId:"std-frontdesk-dob-capture",standardVersion:1,status:dobThreeS.requirementStatus,auditResult:dobThreeS.evaluation.auditResult,missing:dobThreeS.evaluation.missing,unknown:dobThreeS.evaluation.unknown,freshness:dobThreeS.evaluation.freshness}:null,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"DOB detail unavailable."},{status:502,headers:{"cache-control":"no-store"}});
 }
}
