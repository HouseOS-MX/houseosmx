import {authorizeDataAccess,unavailableDataResponse,cloudbedsWorkReadPermissions} from '@/server/data-access';
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {persistRoomMoveWorkInvalidations} from "@/server/room-move-work-state";
import {syncTurnoverThreeSIfActivated,degradedTurnoverGovernance} from "@/server/turnover-three-s";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {withCanonicalSourceRequest} from "@/server/canonical-refresh-diagnostics";
export const runtime="nodejs";export const dynamic="force-dynamic";export async function GET(){return withCanonicalSourceRequest(async()=>{
 const auth=await authorizeDataAccess(cloudbedsWorkReadPermissions);if('response' in auth)return auth.response;
 let component="OPERATIONS_QUEUE";
 try{
  const queue=await getCloudbedsOperationsQueue();
  component="ROOM_MOVE_WORK_INVALIDATION";await persistRoomMoveWorkInvalidations(queue.date,queue.turnover);
  component="TURNOVER_THREE_S";
  try{await syncTurnoverThreeSIfActivated(queue)}catch(error){
   const turnoverGovernance=degradedTurnoverGovernance(queue,error);
   console.error(JSON.stringify({event:"turnover_readiness_degraded",component,reason:turnoverGovernance.reason}));
   return Response.json({...queue,turnoverGovernance},{status:200,headers:{"cache-control":"no-store"}});
  }
  return Response.json(queue,{status:200,headers:{"cache-control":"no-store"}});
 }catch(error){
  // Keep guest data and arbitrary upstream messages out of diagnostic logs.
  console.error(JSON.stringify({event:"housekeeping_source_failed",component,errorClass:error instanceof Error?error.constructor.name:"Unknown",reason:error instanceof Error&&error.message==="Canonical governed turnover Requirement linkage is incomplete; Three-S activation was not applied."?"INCOMPLETE_GOVERNED_LINKAGE":"REQUEST_FAILED"}));
  return unavailableDataResponse(cloudbedsFailureResponse(error,"Cloudbeds operations queue failed.")!);
 }
})}
