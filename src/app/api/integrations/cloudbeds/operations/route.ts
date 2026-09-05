import {authorizeApi} from "@/server/api-authorization";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {persistRoomMoveWorkInvalidations} from "@/server/room-move-work-state";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){
 const access=await authorizeApi(["HOUSE_OVERVIEW_VIEW","HOUSEKEEPING_VIEW","LIVING_HOUSE_VIEW","FRONT_DESK_VIEW","CLOUDBEDS_INTEGRATION_VIEW"]);if(access.response)return access.response;
try{const queue=await getCloudbedsOperationsQueue();await persistRoomMoveWorkInvalidations(queue.date,[...queue.turnover,...queue.arrivalReadiness]);return Response.json(queue,{status:200,headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Cloudbeds operations queue failed."},{status:502,headers:{"cache-control":"no-store"}})}}
