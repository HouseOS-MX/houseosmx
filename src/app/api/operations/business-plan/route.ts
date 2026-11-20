import {authorizeDataAccess} from '@/server/data-access';
import {canReadBusinessPlan} from '@/domain/business-plan';
import {readBusinessPlanSnapshot} from '@/server/business-plan-snapshot';

export const runtime='nodejs',dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
export async function GET(){
 try{
  const access=await authorizeDataAccess(['HOUSE_OVERVIEW_VIEW']);
  if('response'in access)return access.response;
  if(!canReadBusinessPlan(access.user,access.profile))return Response.json({ok:false,error:'Active Owner access to Apapacho is required.'},{status:403,headers});
  return Response.json({ok:true,snapshot:readBusinessPlanSnapshot()},{headers});
 }catch{return Response.json({ok:false,error:'Saved plan import unavailable. Open the OneDrive source from an authorized session; no progress is confirmed.'},{status:503,headers});}
}
