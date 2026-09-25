import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {persistRoomMoveWorkInvalidations} from "@/server/room-move-work-state";
import {syncTurnoverThreeSIfActivated} from "@/server/turnover-three-s";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});try{const queue=await getCloudbedsOperationsQueue();await persistRoomMoveWorkInvalidations(queue.date,queue.turnover);await syncTurnoverThreeSIfActivated(queue);return Response.json(queue,{status:200,headers:{"cache-control":"no-store"}})}catch(error){return cloudbedsFailureResponse(error,"Cloudbeds operations queue failed.")!}}
