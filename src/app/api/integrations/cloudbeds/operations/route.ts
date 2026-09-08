import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCurrentHousekeepingOperationsQueue} from "@/server/housekeeping-rollover";
import {persistRoomMoveWorkInvalidations} from "@/server/room-move-work-state";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});try{const queue=await getCurrentHousekeepingOperationsQueue();await persistRoomMoveWorkInvalidations(queue.date,queue.turnover);return Response.json(queue,{status:200,headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Cloudbeds operations queue failed."},{status:502,headers:{"cache-control":"no-store"}})}}
