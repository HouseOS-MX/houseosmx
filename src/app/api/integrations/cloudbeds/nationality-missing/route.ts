import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getCloudbedsInHouseNationalityDetails} from "@/server/cloudbeds-nationality-detail";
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
  const [result,today]=await Promise.all([
   getCanonicalCloudbedsGuests(),
   getCanonicalCloudbedsToday().catch(()=>null),
  ]);
  const detail=await getCloudbedsInHouseNationalityDetails(result.data.guests,result.data.date);
  const missing=detail.guests.filter(guest=>!guest.origin).sort((a,b)=>(a.checkIn||"").localeCompare(b.checkIn||"")||a.guestName.localeCompare(b.guestName));
  const expectedGuests=today?.data.counts.inHouseGuests??detail.guests.length;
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
   originStatus:"UNKNOWN" as const,
   checkInAudit:actors[guest.reservationID]??{reservationID:guest.reservationID,checkedInAt:null,actorType:null,actorID:null,actorName:null,attribution:"HISTORY_NOT_CAPTURED" as const},
  }));
  const known=Math.max(0,detail.guests.length-missingGuests.length);
  return Response.json({
   ok:true,
   date:result.data.date,
   asOf:new Date().toISOString(),
   source:"CLOUDBEDS_PMS",
   coverage:{expectedGuests,rosterGuests:detail.guests.length,known,unknown:missingGuests.length,shortfall:Math.max(0,expectedGuests-detail.guests.length)},
   missingGuests,
   diagnostics:{source:detail.source,profileLookups:detail.profileLookups,reservationLookups:detail.reservationLookups,lookupFailures:detail.lookupFailures},
   tracking,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,error:error instanceof Error?error.message:"Nationality detail unavailable."},{status:502,headers:{"cache-control":"no-store"}});
 }
}
