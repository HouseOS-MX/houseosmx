import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {persistRoomMoveWorkInvalidations} from "@/server/room-move-work-state";
import {syncTurnoverThreeSIfActivated} from "@/server/turnover-three-s";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(){
 const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 let component="OPERATIONS_QUEUE";
 try{
  const queue=await getCloudbedsOperationsQueue();
  component="ROOM_MOVE_WORK_INVALIDATION";await persistRoomMoveWorkInvalidations(queue.date,queue.turnover);
  component="TURNOVER_THREE_S";await syncTurnoverThreeSIfActivated(queue);
  return Response.json(queue,{status:200,headers:{"cache-control":"no-store"}});
 }catch(error){
  // Keep guest data and arbitrary upstream messages out of diagnostic logs.
  console.error(JSON.stringify({event:"housekeeping_source_failed",component,errorClass:error instanceof Error?error.constructor.name:"Unknown",reason:error instanceof Error&&error.message==="Canonical governed turnover Requirement linkage is incomplete; Three-S activation was not applied."?"INCOMPLETE_GOVERNED_LINKAGE":"REQUEST_FAILED"}));
  return cloudbedsFailureResponse(error,"Cloudbeds operations queue failed.")!;
 }
}
