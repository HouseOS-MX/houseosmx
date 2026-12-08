import type {MaintenanceTicket,ToolsState} from '@/domain/tools';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {authorizeDataAccess} from '@/server/data-access';
import {getSharedDocument,saveSharedDocument} from '@/server/house-store';
import {projectToolsState,toolsActorScope} from '@/server/scoped-tools-access';
import {isProviderUnavailableError,providerUnavailableResponse} from '@/server/provider-errors';

export const runtime='nodejs';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});

export const POST=withHumanAttribution(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
 try{
  const access=await authorizeDataAccess(['MAINTENANCE_VERIFY']);
  if('response' in access)return access.response;
  const {user,profile}=access;
  if(!user.active||user.role!=='Owner')return reply({error:'Only an Owner can close without verification.'},403);
  const {id}=await params;
  const document=await getSharedDocument('tools'),state=document?.state as ToolsState|undefined;
  if(!document||!state||!Array.isArray(state.maintenanceTickets))return reply({error:'Maintenance is unavailable.'},503);
  const ticket=state.maintenanceTickets.find(row=>row.id===id);
  if(!ticket||!toolsActorScope(state,profile,user).maintenance(ticket as unknown as Record<string,unknown>))return reply({error:'Ticket unavailable.'},404);
  const envelope=(doc:typeof document)=>reply({ok:true,scope:'tools',revision:doc.revision,state:projectToolsState(doc.state,profile,user),updatedAt:doc.updatedAt,updatedBy:doc.updatedBy});
  if(ticket.ownerClosure)return envelope(document);
  const expected=await request.json().catch(()=>null);
  if(expected?.status!==ticket.status||expected?.stepsRevision!==(ticket.workSteps?.revision??0))return reply({error:'This ticket changed. Refresh and review it before closing.'},409);
  if(!['OPEN','DIAGNOSING','ASSIGNED','SUBMITTED'].includes(ticket.status))return reply({error:'This ticket already reached verification or closure.'},409);
  const ownerClosure={at:new Date().toISOString(),userId:user.id,name:user.displayName};
  const addReceipt=(row:MaintenanceTicket)=>row.id===id?{...row,ownerClosure}:row;
  const saved=await saveSharedDocument('tools',{...state,maintenanceTickets:state.maintenanceTickets.map(addReceipt)},document.revision,user.displayName,(before)=>{
   const canonical=before as ToolsState;
   if(!canonical.maintenanceTickets.some(row=>row.id===id))throw Error('Missing stored ticket');
   return {...canonical,maintenanceTickets:canonical.maintenanceTickets.map(addReceipt)};
  },true,true);
  if(!saved.ok)return reply({error:'Maintenance changed while closing. Refresh and check this ticket.'},409);
  return envelope(saved.document);
 }catch(error){
  if(isProviderUnavailableError(error))return providerUnavailableResponse(error);
  return reply({error:'Closure could not be confirmed. Refresh the queue before retrying.'},503);
 }
});
