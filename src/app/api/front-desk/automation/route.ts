import {authorizeDataAccess} from '@/server/data-access';
import {readScheduledOperationalReceipt} from '@/server/scheduled-operational-status';
import {liveCalendarDate} from '@/server/live-core-readiness';
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(){
 const auth=await authorizeDataAccess(['FRONT_DESK_VIEW']);if('response' in auth)return auth.response;
 try{
  const receipt=await readScheduledOperationalReceipt('FRONT_DESK',liveCalendarDate());
  if(!receipt)return Response.json({ok:false,error:'Current Front Desk controls are not confirmed. The shared scheduled refresh must establish them.'},{status:503,headers:{'cache-control':'no-store'}});
  return Response.json({...receipt.value,sourceState:receipt.state,confirmedAt:receipt.confirmedAt},{headers:{'cache-control':'no-store'}});
 }catch{return Response.json({ok:false,error:'Saved Front Desk controls are unavailable.'},{status:503,headers:{'cache-control':'no-store'}});}
}
// Compatibility for already-open clients: this remains an authorized saved read.
export const POST=GET;
