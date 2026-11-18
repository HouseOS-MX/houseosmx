import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {reconcileRoomMovePhysical,type RoomMoveReconciliationCommand} from '@/server/room-move-physical-reconciliation';
import {readOwnerPhysicalHolds,clearOwnerPhysicalHolds,type HoldClearanceCommand} from '@/server/room-move-hold-clearance';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request:Request){
 const auth=await authorizeDataAccess(['BED_DISCREPANCY_RECONCILE']);if('response'in auth)return auth.response;
 try{return await readOwnerPhysicalHolds(auth.user,auth.profile,new URL(request.url).searchParams.get('operationId')||undefined);}catch{return Response.json({ok:false,error:'Saved physical holds are unavailable.'},{status:503});}
}
export const POST=withHumanAttribution(async(request:Request)=>{
 const auth=await authorizeDataAccess(['BED_DISCREPANCY_RECONCILE']);if('response'in auth)return auth.response;
 const body=await request.json().catch(()=>null);
 if(body?.action==='CLEAR_OWNER_PHYSICAL_HOLDS')return clearOwnerPhysicalHolds(body as HoldClearanceCommand,auth.user,auth.profile);
 if(!body||Object.keys(body).some(k=>!['date','workId','caseId','operationId','note','physicallyConfirmed','expectedHouseRevision','expectedWorkRevision'].includes(k))||!['date','workId','caseId','operationId','note'].every(k=>typeof body[k]==='string'))return Response.json({ok:false,error:'A bounded physical reconciliation command is required.'},{status:400});
 return reconcileRoomMovePhysical(body as RoomMoveReconciliationCommand,auth.user,auth.profile);
});
