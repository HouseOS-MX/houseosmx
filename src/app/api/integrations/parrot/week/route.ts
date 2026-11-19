import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {readBarInHousePopulation,projectBarGuestYield} from '@/server/bar-guest-yield';
import {getFastParrotWeekSnapshot} from "@/server/parrot-week-fast";
import {syncBarRevenueThreeSIfActivated} from "@/server/bar-revenue-three-s";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||STAFF_OVERVIEW_PROPERTY;

export async function GET(){
  const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPermission(profile,'BAR_VIEW')||!hasPropertyAccess(profile,PROPERTY_ID))return permissionDenied("BAR_VIEW");
  try{const [snapshot,population]=await Promise.all([getFastParrotWeekSnapshot(),readBarInHousePopulation(profile)]);await syncBarRevenueThreeSIfActivated(snapshot);return Response.json({...snapshot,guestYield:projectBarGuestYield(snapshot,population)},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Parrot weekly performance unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}
