import {authorizeDataAccess} from '@/server/data-access';
import {canReadBusinessPlan} from '@/domain/business-plan';
import {readBusinessPlanSnapshot} from '@/server/business-plan-snapshot';

export const runtime='nodejs',dynamic='force-dynamic';
const headers={'cache-control':'private, no-store',Vary:'Cookie'};
export async function GET(){
 try{
  const access=await authorizeDataAccess(['HOUSE_OVERVIEW_VIEW']);
  if('response'in access)return access.response;
  if(!canReadBusinessPlan(access.user,access.profile)||(process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192')!=='8335835769864192')return Response.json({ok:false,error:'Active Owner access to Apapacho is required.'},{status:403,headers});
  const snapshot=readBusinessPlanSnapshot();
  const live=await import('@/server/business-plan-live').then(m=>m.readLivePlan(access.user.id,access.profile)).catch(()=>null);
  return Response.json({ok:true,snapshot,live},{headers});
 }catch{return Response.json({ok:false,error:'Saved plan import unavailable. Open the OneDrive source from an authorized session; no progress is confirmed.'},{status:503,headers});}
}
