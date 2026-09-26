import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCloudbedsManagementView,type CloudbedsManagementView} from "@/server/cloudbeds-management";
import {getCanonicalData} from "@/server/canonical-data";
import {syncFutureOccupancyThreeSIfActivated} from "@/server/future-occupancy-three-s";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});if(!await userHasPermissionResolved(user,"OWNER_FINANCIAL_HEALTH"))return permissionDenied("OWNER_FINANCIAL_HEALTH");try{const result=await getCanonicalData<CloudbedsManagementView>({domain:"management",source:"CLOUDBEDS_MANAGEMENT",propertyId:PROPERTY_ID,ttlMs:60_000,staleIfErrorMs:30*60_000,serviceDate:value=>value.today.date,loader:getCloudbedsManagementView});await syncFutureOccupancyThreeSIfActivated({view:result.data,freshness:result.sync.freshness});return Response.json({...result.data,sync:result.sync},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Management financial view unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}
