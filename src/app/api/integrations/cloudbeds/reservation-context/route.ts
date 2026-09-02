import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCloudbedsReservationContext} from "@/server/cloudbeds-reservation-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"RESERVATION_DETAIL_VIEW"))return permissionDenied("RESERVATION_DETAIL_VIEW");const reservationID=new URL(request.url).searchParams.get("reservationID")?.trim();if(!reservationID)return Response.json({ok:false,error:"reservationID is required."},{status:400});try{return Response.json(await getCloudbedsReservationContext(reservationID),{headers:{"cache-control":"private, max-age=60"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Reservation context unavailable."},{status:502,headers:{"cache-control":"no-store"}})}}
