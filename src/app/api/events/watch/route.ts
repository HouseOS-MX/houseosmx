import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {authorizeDataAccess} from '@/server/data-access';
import {watchEventLead} from '@/server/handover-events';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};

export async function GET(){
 const access=await authorizeDataAccess(['EVENTS_VIEW']);
 if('response' in access)return access.response;
 if(!canAccessProductionPath(access.profile,'/operations/events')||access.user.role==='Time Clock'||access.user.role==='Volunteer')
  return new Response(null,{status:403,headers});
 try{
  return Response.json({userId:access.user.id,...await watchEventLead(access.user)},{headers});
 }catch{
  return Response.json({error:'Event reminders unavailable. Check Event Command.'},{status:503,headers});
 }
}
